import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type { EconomySettings } from "./economy-settings.ts";

type Flags = Pick<EconomySettings, "smartContext" | "smartOutput" | "antiLoop" | "readCache">;

function summarize(log: string) {
	const middle = log.slice(2000, -2500);
	const diagnostics = middle
		.split("\n")
		.filter((line) => /error|failed|fatal|exception|warning|traceback|panic/i.test(line))
		.join("\n");
	return [
		log.slice(0, 2000),
		"[Log shortened for context. Inspect the full result in the transcript or request a narrower range.]",
		diagnostics.slice(0, 4000),
		log.slice(-2500),
	].join("\n");
}

/** Project text results for requests only; never modify the saved transcript or tool calls. */
export function optimizeContext(messages: AgentMessage[], flags: Flags): AgentMessage[] {
	if (!flags.smartContext && !flags.smartOutput && !flags.readCache && !flags.antiLoop) return messages;
	const calls = new Map<string, string>();
	const reads = new Map<string, { text: string; indices: number[] }>();
	const result = messages.slice();
	let previous = "",
		repeats = 0;
	function replace(index: number, text: string) {
		const m = messages[index];
		if (m.role === "toolResult") result[index] = { ...m, content: [{ type: "text", text }] };
	}
	for (const [index, m] of messages.entries()) {
		if (m.role === "user") {
			previous = "";
			repeats = 0;
		}
		if (m.role === "assistant") {
			for (const part of m.content)
				if (part.type === "toolCall" && (flags.antiLoop || part.name === "read")) {
					const { label: _, ...args } = part.arguments;
					calls.set(part.id, JSON.stringify([part.name, args]));
				}
		}
		if (m.role !== "toolResult") continue;
		const key = calls.get(m.toolCallId);
		calls.delete(m.toolCallId);
		const block = m.content[0];
		if (m.content.length !== 1 || block?.type !== "text") {
			previous = "";
			repeats = 0;
			continue;
		}
		let text = block.text;
		if (key && m.toolName === "read" && !m.isError && (flags.readCache || flags.smartContext)) {
			const prior = reads.get(key);
			if (prior && prior.text === text) {
				if (flags.readCache && text.length > 256)
					text = "[Unchanged: see earlier read of the same path and range above.]";
				prior.indices.push(index);
			} else {
				if (flags.smartContext && prior && prior.text.length > 512) {
					for (const old of prior.indices) replace(old, "[Superseded: see later read of this path and range.]");
				}
				reads.set(key, { text, indices: [index] });
			}
		}
		if (flags.smartOutput && text.length > 12000 && (m.toolName === "bash" || m.toolName === "powershell"))
			text = summarize(text);
		if (flags.antiLoop) {
			const signature = JSON.stringify([m.toolName, key, m.isError, block.text]);
			repeats = signature === previous ? repeats + 1 : 1;
			previous = signature;
			if (repeats >= 3)
				text +=
					"\n[Repeated identical result. Change strategy or use the existing evidence instead of retrying unchanged.]";
		}
		if (text !== block.text) replace(index, text);
	}
	return result;
}
