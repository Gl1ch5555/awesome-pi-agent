import { expect, test } from "vitest";
import { usageLine } from "../src/core/economy-usage.ts";

const usage = { input: 20, output: 100, cacheRead: 80, cacheWrite: 0 };
test("speed is end-to-end output throughput and independent of details", () => {
	expect(usageLine({ usage, durationMs: 2000 }, { speed: true, detailedStats: false })).toEqual({
		speed: "50.0 tok/s",
		details: "",
	});
	const info = usageLine({ usage, durationMs: 65000 }, { speed: false, detailedStats: true });
	expect(info.speed).toBe("");
	expect(info.details).toContain("1m 5s");
	expect(info.details).toContain("80%");
});
test("legacy and empty responses do not fabricate throughput", () => {
	for (const durationMs of [undefined, 0, -1])
		expect(usageLine({ usage, durationMs }, { speed: true, detailedStats: false }).speed).toBe("");
	expect(
		usageLine({ usage: { ...usage, output: 0 }, durationMs: 500 }, { speed: true, detailedStats: false }).speed,
	).toBe("");
});
