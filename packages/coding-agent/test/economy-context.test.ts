import type { AgentMessage } from "@earendil-works/pi-agent-core";
import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-ai";
import { expect, test } from "vitest";
import { optimizeContext } from "../src/core/economy-context.ts";

const off = { readCache: false, smartContext: false, smartOutput: false, antiLoop: false };
function pair(id: string, text: string, name = "read", offset = 1): AgentMessage[] {
	return [
		fauxAssistantMessage([fauxToolCall(name, { path: "file", offset }, { id })]),
		{
			role: "toolResult",
			toolCallId: id,
			toolName: name,
			timestamp: 1,
			isError: false,
			content: [{ type: "text", text }],
		},
	];
}
const body = "original".repeat(200);
test("deduplicates exact reads only, keeps original history", () => {
	const m = [...pair("a", body), ...pair("b", body), ...pair("c", body, "read", 2)];
	expect(optimizeContext(m, off)).toBe(m);
	const result = optimizeContext(m, { ...off, readCache: true });
	expect(result[1]).toBe(m[1]);
	expect(result[5]).toBe(m[5]);
	expect(JSON.stringify(result[3])).not.toContain(body);
	expect(JSON.stringify(m[3])).toContain(body);
});
test("superseded read and its duplicates refer to retained version", () => {
	const m = [...pair("a", body), ...pair("b", body), ...pair("c", "updated")];
	const result = optimizeContext(m, { ...off, smartContext: true, readCache: true });
	expect(JSON.stringify(result)).not.toContain(body);
	expect(result[5]).toBe(m[5]);
});
test("shell summaries preserve diagnostics, bounded size and original log", () => {
	const m = pair("a", `${"ok\n".repeat(5000)}ERROR 123\n${"ok\n".repeat(5000)}`, "bash");
	const result = JSON.stringify(optimizeContext(m, { ...off, smartOutput: true })[1]);
	expect(result).toContain("ERROR 123");
	expect(result.length).toBeLessThan(10000);
	expect(JSON.stringify(m[1]).length).toBeGreaterThan(30000);
});
test("flags third repeat without changing earlier prefix", () => {
	const m = [...pair("a", body), ...pair("b", body), ...pair("c", body)];
	const result = optimizeContext(m, { ...off, antiLoop: true });
	expect(result.slice(0, 5)).toEqual(m.slice(0, 5));
	expect(JSON.stringify(result[5])).toContain("Repeated");
});
