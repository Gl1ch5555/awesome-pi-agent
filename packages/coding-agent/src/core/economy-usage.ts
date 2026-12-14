import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type { SessionStats } from "./agent-session.ts";
import { formatToolDuration } from "./tools/render-utils.ts";

type Counts = Omit<SessionStats["tokens"], "total">;
export function countUsage(u: Counts): number {
	return u.input + u.output + u.cacheRead + u.cacheWrite;
}
function cacheRate(u: Counts): string {
	const prompt = u.input + u.cacheRead + u.cacheWrite;
	return prompt ? `${Math.round((100 * u.cacheRead) / prompt)}%` : "—";
}

/** Completed response throughput, including first-token latency. */
export function usageLine(
	message: { usage: Counts; durationMs?: number } | undefined,
	flags: { speed: boolean; detailedStats: boolean },
) {
	const ms = message?.durationMs ?? 0;
	const u = message?.usage;
	return {
		speed: flags.speed && u && u.output > 0 && ms > 0 ? `${((1000 * u.output) / ms).toFixed(1)} tok/s` : "",
		details:
			flags.detailedStats && u
				? [ms > 0 ? formatToolDuration(ms) : "", `in ${u.input}`, `out ${u.output}`, `cache ${cacheRate(u)}`]
						.filter(Boolean)
						.join(" · ")
				: "",
	};
}

/** Actual provider counters and local context estimates are deliberately separate. */
export function usageReport(
	stats: SessionStats,
	messages: AgentMessage[],
	prompt: string,
	tools: string,
	extra: { architect: number; memory: number; warming: number },
) {
	const u = stats.tokens;
	const sizes = { read: 0, shell: 0, other: 0, thinking: 0, answers: 0 };
	for (const m of messages) {
		if (m.role === "toolResult") {
			const key = m.toolName === "read" ? "read" : ["bash", "powershell"].includes(m.toolName) ? "shell" : "other";
			for (const part of m.content) if (part.type === "text") sizes[key] += part.text.length;
		} else if (m.role === "assistant") {
			for (const part of m.content) {
				if (part.type === "text") sizes.answers += part.text.length;
				if (part.type === "thinking") sizes.thinking += part.thinking.length;
			}
		}
	}
	const estimate = (n: number) => Math.ceil(n / 4);
	return [
		`Session · ${u.total} tokens · ${stats.toolCalls} tool calls`,
		`Input ${u.input} · output ${u.output}`,
		`Cache read ${u.cacheRead} · write ${u.cacheWrite} · hit ${cacheRate(u)}`,
		`Cache warming (included) ${extra.warming}`,
		stats.cost > 0 ? `Estimated cost $${stats.cost.toFixed(4)}` : "Cost unavailable or zero",
		`Separate since open (only while statistics enabled) · architect ${extra.architect} · memory review ${extra.memory}`,
		"Current text estimates (~4 chars/token, not billing)",
		`System ${estimate(prompt.length)} · tools ${estimate(tools.length)}`,
		`Reads ${estimate(sizes.read)} · shell ${estimate(sizes.shell)} · other results ${estimate(sizes.other)}`,
		`Thinking ${estimate(sizes.thinking)} · answers ${estimate(sizes.answers)}`,
	].join("\n");
}
