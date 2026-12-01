import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type { ImageContent } from "@earendil-works/pi-ai";
import type { AgentSessionEvent } from "../../core/agent-session.ts";
import type { LiveWebInstanceInfo } from "../../core/live-instance-registry.ts";

export interface LiveWebStateSnapshot {
	cwd: string;
	sessionFile?: string | null;
	isStreaming: boolean;
	messages: AgentMessage[];
	model?: { provider: string; id: string } | null;
	thinkingLevel?: string;
}

export interface LiveWebBridgeCallbacks {
	onStateSync: (state: LiveWebStateSnapshot) => Promise<void> | void;
	onEvent: (event: AgentSessionEvent) => Promise<void> | void;
	onDisconnect: (reason?: string) => void;
}

export class LiveWebBridge {
	readonly instance: LiveWebInstanceInfo;
	private readonly callbacks: LiveWebBridgeCallbacks;
	private abortController: AbortController | undefined;
	private attached = false;
	private manualDisconnect = false;
	isRemoteStreaming = false;

	constructor(instance: LiveWebInstanceInfo, callbacks: LiveWebBridgeCallbacks) {
		this.instance = instance;
		this.callbacks = callbacks;
	}

	isAttached(): boolean {
		return this.attached;
	}

	async connect(): Promise<void> {
		this.manualDisconnect = false;
		this.abortController = new AbortController();
		const stateRes = await fetch(`${this.instance.url}/api/state`, {
			signal: this.abortController.signal,
		});
		if (!stateRes.ok) {
			throw new Error(`Live session state failed: HTTP ${stateRes.status}`);
		}
		const state = (await stateRes.json()) as LiveWebStateSnapshot;
		this.isRemoteStreaming = Boolean(state.isStreaming);
		this.attached = true;
		await this.callbacks.onStateSync(state);
		void this.pumpEvents(this.abortController.signal);
	}

	private async pumpEvents(signal: AbortSignal): Promise<void> {
		try {
			const res = await fetch(`${this.instance.url}/api/events`, {
				headers: { Accept: "text/event-stream" },
				signal,
			});
			if (!res.ok || !res.body) {
				throw new Error(`SSE stream failed: HTTP ${res.status}`);
			}
			const reader = res.body.getReader();
			const decoder = new TextDecoder();
			let buffer = "";
			while (!signal.aborted) {
				const { done, value } = await reader.read();
				if (done) break;
				buffer += decoder.decode(value, { stream: true });
				let idx: number;
				while ((idx = buffer.indexOf("\n\n")) !== -1) {
					const rawBlock = buffer.slice(0, idx);
					buffer = buffer.slice(idx + 2);
					for (const line of rawBlock.split("\n")) {
						if (!line.startsWith("data:")) continue;
						const jsonStr = line.slice(5).trim();
						if (!jsonStr) continue;
						try {
							const payload = JSON.parse(jsonStr) as Record<string, unknown>;
							const type = payload.type;
							if (type === "session_changed") {
								const sRes = await fetch(`${this.instance.url}/api/state`, { signal });
								if (sRes.ok) {
									const nextState = (await sRes.json()) as LiveWebStateSnapshot;
									this.isRemoteStreaming = Boolean(nextState.isStreaming);
									await this.callbacks.onStateSync(nextState);
								}
								continue;
							}
							if (type === "agent_start") this.isRemoteStreaming = true;
							if (type === "agent_end" || type === "agent_settled") this.isRemoteStreaming = false;
							if (typeof type === "string" && type !== "question_request") {
								await this.callbacks.onEvent(payload as unknown as AgentSessionEvent);
							}
						} catch {
							// Ignore malformed SSE event chunks
						}
					}
				}
			}
		} catch (err) {
			if (!this.manualDisconnect && !signal.aborted) {
				this.attached = false;
				this.callbacks.onDisconnect(err instanceof Error ? err.message : String(err));
				return;
			}
		}
		if (!this.manualDisconnect && !signal.aborted) {
			this.attached = false;
			this.callbacks.onDisconnect("Web UI session closed");
		}
	}

	async sendPrompt(text: string, images?: ImageContent[]): Promise<void> {
		const res = await fetch(`${this.instance.url}/api/prompt`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				text,
				...(images && images.length > 0 ? { images } : {}),
			}),
		});
		if (!res.ok) {
			const data = (await res.json().catch(() => ({}))) as { error?: string };
			throw new Error(data.error || `HTTP ${res.status}`);
		}
	}

	async abort(): Promise<void> {
		await fetch(`${this.instance.url}/api/abort`, { method: "POST" }).catch(() => {});
	}

	disconnect(): void {
		this.manualDisconnect = true;
		this.attached = false;
		this.isRemoteStreaming = false;
		this.abortController?.abort();
		this.abortController = undefined;
	}
}
