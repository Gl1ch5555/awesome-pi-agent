import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-ai";
import { afterEach, expect, it, vi } from "vitest";
import { createToolSearchExtension } from "../../src/extensions/tool-search/index.ts";
import { createHarness, type Harness } from "./harness.ts";

let harness: Harness;
afterEach(() => harness?.cleanup());

it("compacts default docs once without changing the prefix for a different task", async () => {
	harness = await createHarness({ settings: { economy: { adaptivePrompt: true } } });
	const { session } = harness;
	harness.setResponses([fauxAssistantMessage("hello"), fauxAssistantMessage("done")]);
	await session.prompt("hi");
	const prefix = session.systemPrompt;
	expect(prefix).toContain("pi-awesome.md");
	expect(prefix).not.toContain("docs/sdk.md");
	await session.prompt("design a database migration with rollback");
	expect(session.systemPrompt).toBe(prefix);
});
it("adapts only the default thinking level, per request", async () => {
	harness = await createHarness({
		settings: { economy: { smartThinking: true } },
		models: [{ id: "reason", reasoning: true }],
	});
	const { session } = harness;
	session.agent.state.thinkingLevel = "medium";
	const seen: (string | undefined)[] = [];
	for (const prompt of ["hello!", "debug the race condition", "thanks"]) {
		if (prompt === "thanks") session.setThinkingLevel("high");
		harness.setResponses([
			(_, options) => {
				seen.push(options?.reasoning);
				return fauxAssistantMessage("done");
			},
		]);
		await session.prompt(prompt);
		if (prompt !== "thanks") expect(session.thinkingLevel).toBe("medium");
	}
	expect(seen).toEqual(["minimal", "medium", "high"]);
});

it("skips trivial reviews but keeps short preferences", async () => {
	harness = await createHarness({
		initialActiveToolNames: ["memory"],
		settings: { memory: { reviewEnabled: true, nudgeInterval: 1 }, economy: { smartMemory: true } },
	});
	const review = vi
		.spyOn(harness.session as unknown as { _executeMemoryReview: () => Promise<void> }, "_executeMemoryReview")
		.mockResolvedValue();
	harness.setResponses([fauxAssistantMessage("ok"), fauxAssistantMessage("ok")]);
	await harness.session.prompt("Спасибо!");
	expect(review).not.toHaveBeenCalled();
	await harness.session.prompt("Always use bun");
	expect(review).toHaveBeenCalledOnce();
});

it("applies live economy changes only at the next prompt boundary", async () => {
	harness = await createHarness({
		initialActiveToolNames: ["read", "web_fetch"],
		settings: { economy: { adaptivePrompt: false, lazyTools: false } },
		extensionFactories: [createToolSearchExtension()],
	});
	const { session, settingsManager } = harness;
	await session.bindExtensions({});
	harness.setResponses([
		() => {
			settingsManager.setEconomySettings({ adaptivePrompt: true, lazyTools: true });
			return fauxAssistantMessage("first");
		},
		fauxAssistantMessage("second"),
		fauxAssistantMessage("third"),
		fauxAssistantMessage("fourth"),
	]);
	await session.prompt("first");
	expect(session.systemPrompt).toContain("docs/sdk.md");
	expect(session.getActiveToolNames()).toEqual(["read", "web_fetch"]);
	await session.prompt("second");
	expect(session.getActiveToolNames()).toEqual(["read", "tool_search"]);
	expect(session.systemPrompt).not.toContain("docs/sdk.md");
	settingsManager.setEconomySettings({ adaptivePrompt: false });
	await session.prompt("third");
	expect(session.systemPrompt).toContain("docs/sdk.md");
	expect(session.getActiveToolNames()).toEqual(["read", "tool_search"]);
	settingsManager.setEconomySettings({ lazyTools: false });
	await session.prompt("fourth");
	expect(session.getActiveToolNames()).toEqual(["read", "web_fetch"]);
	expect(session.systemPrompt).toContain("docs/sdk.md");
});

it("loads a lazy tool through real tool_search and keeps it active", async () => {
	harness = await createHarness({
		initialActiveToolNames: ["read", "web_fetch"],
		settings: { economy: { lazyTools: true } },
		extensionFactories: [createToolSearchExtension()],
	});
	const { session } = harness;
	await session.bindExtensions({});
	expect(session.getActiveToolNames()).toEqual(["read", "tool_search"]);
	expect(session.getAllTools().find((tool) => tool.name === "web_fetch")?.exposure).toBe("deferred");
	harness.setResponses([
		fauxAssistantMessage([fauxToolCall("tool_search", { query: "web_fetch" })], { stopReason: "toolUse" }),
		fauxAssistantMessage("done"),
	]);
	await session.prompt("fetch");
	expect(session.getActiveToolNames()).toContain("web_fetch");
});
it("never removes tools without search", async () => {
	harness = await createHarness({ initialActiveToolNames: ["web_fetch"], settings: { economy: { lazyTools: true } } });
	expect(harness.session.getActiveToolNames()).toContain("web_fetch");
});
