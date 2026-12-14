import { expect, test } from "vitest";
import { buildSystemPromptSections } from "../src/core/system-prompt.ts";
import { codemodeToolSystemPromptContribution as cm } from "../src/extensions/codemode/tool.ts";

test("codemode keeps batching guidance without extension metadata", () => {
	const { rules } = buildSystemPromptSections({ cwd: "/demo", selectedTools: ["codemode"] });
	expect(rules).toContain("Promise.allSettled");
});

test("rules only recommend exposed tools and explain batching once", () => {
	const { rules } = buildSystemPromptSections({
		cwd: "/demo",
		selectedTools: ["bash", "codemode", "grep"],
		hiddenTools: ["grep"],
		toolGuidelines: { codemode: [...cm.guidelines] },
	});
	expect(rules.match(/Promise\.allSettled/g)).toHaveLength(1);
	expect(rules).not.toMatch(/\b(grep|find|ls|powershell|web_search|web_fetch|edit|write)\b/i);
	expect(rules).toContain("bash, codemode");
});
