import { expect, it } from "vitest";
import { ECONOMY_KEYS } from "../src/core/economy-settings.ts";
import { renderWebUiHtml } from "../src/modes/web/web-ui-html.ts";

it("connects the economy controls, inline usage and report to the embedded app", () => {
	const html = renderWebUiHtml();
	const script = html.match(/<script type="module"[^>]*>([\s\S]*?)<\/script>/)?.[1] ?? "";
	expect(script.includes("pi-economy")).toBe(true);
	for (const key of ECONOMY_KEYS) expect(script.includes(`"${key}"`)).toBe(true);
	expect(script.includes("s.economyUsage")).toBe(true);
	expect(script.includes('q==="/usage"')).toBe(true);
	expect(() => new Function(script)).not.toThrow();
});
