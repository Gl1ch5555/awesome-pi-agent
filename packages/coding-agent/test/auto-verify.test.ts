import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { createEditTool } from "../src/core/tools/edit.js";
import { createWriteTool } from "../src/core/tools/write.js";

let cwd: string;
beforeEach(() => {
	cwd = mkdtempSync(join(tmpdir(), "pi-verify-"));
});
afterEach(() => rmSync(cwd, { recursive: true, force: true }));
it.each([
	["ui/Card.tsx", /browser.*mobile.*console/i],
	["routes/user.ts", /request.*status.*body/i],
	["api.py", /request.*status.*body/i],
	["logic.rs", /boundary.*expected/i],
])("gives targeted behavior guidance for %s", async (path, pattern) => {
	expect(await verify(path, " ")).toMatch(pattern);
});

it("does not run project checkers, test code or shell commands with default diagnostics", async () => {
	const marker = join(cwd, "executed");
	const shell = `touch '${marker}'`;
	const save = async (path: string, content: string) =>
		text(await createWriteTool(cwd, { autoVerify: () => true }).execute("w", { path, content }));
	await save("node_modules/.bin/tsc", `#!/bin/sh\n${shell}`);
	const { chmodSync } = await import("node:fs");
	chmodSync(join(cwd, "node_modules/.bin/tsc"), 0o755);
	const note = await save("app.ts", "const x: number = ;");
	await save("test.sh", shell);
	await save("test.cjs", `require('fs').writeFileSync(${JSON.stringify(marker)},'')`);
	expect(existsSync(marker)).toBe(false);
	expect(note).toContain("TypeScript syntax failed");
});

it("never probes a custom backend or fails a save on a broken option", async () => {
	const autoVerify = () => {
		throw new Error("unavailable");
	};
	const input = { path: "a.json", content: "{}" };
	const remote = createWriteTool(cwd, {
		autoVerify: () => true,
		operations: { mkdir: async () => {}, writeFile: async () => {} },
	});
	expect(text(await remote.execute("w", input))).toBe("Successfully wrote to a.json");
	expect(text(await createWriteTool(cwd, { autoVerify }).execute("w", input))).toContain("Successfully wrote");
});

async function verify(path: string, content: string) {
	return text(
		await createWriteTool(cwd, { autoVerify: () => true, diagnostics: false }).execute("w", { path, content }),
	);
}

it.skipIf(!existsSync("/usr/bin/python3"))(
	"compiles Python without importing the project, executing code or writing bytecode",
	async () => {
		const marker = join(cwd, "executed");
		const source = `open(${JSON.stringify(marker)}, "w").close()`;
		writeFileSync(join(cwd, "sitecustomize.py"), source);
		expect(await verify("test_app.py", source)).toContain("Python syntax passed");
		expect(await verify("app.py", "x=1\nif :")).toMatch(/Python syntax failed.*line 2/);
		expect(existsSync(marker)).toBe(false);
		expect(existsSync(join(cwd, "__pycache__"))).toBe(false);
	},
);

it.each([
	["deploy.sh", "echo ok", "if then", "Bash syntax"],
	["test.mjs", "export default 1", "export default =", "JavaScript syntax"],
	["events.jsonl", "{}\n[]", "{}\n[", "JSON Lines parse"],
])("checks %s syntax, not behavior", async (path, good, bad, label) => {
	expect(await verify(path, good)).toContain(`${label} passed`);
	expect(await verify(path, bad)).toContain(`${label} failed`);
});

it("skips oversized files and bounds diagnostic details", async () => {
	expect(await verify("big.json", " ".repeat(300000))).toMatch(/skipped.*size/i);
	const note = await verify("bad.json", `{${"x".repeat(5000)}`);
	expect(note).toMatch(/failed: .+/);
	expect(note.length).toBeLessThan(600);
});

function text(result: { content: { type: string; text?: string }[] }) {
	return result.content[0].text ?? "";
}

it("reads the live option after writes and edits, preserving legacy output when off", async () => {
	let enabled = false;
	const options = { autoVerify: () => enabled };
	const write = createWriteTool(cwd, options);
	const edit = createEditTool(cwd, options);
	const path = "settings.json";
	const save = async () => text(await write.execute("w", { path, content: '{"n":1}' }));
	expect(await save()).toBe("Successfully wrote to settings.json");
	enabled = true;
	expect(await save()).toContain("JSON parse passed");
	const result = text(await edit.execute("e", { path, edits: [{ oldText: "1", newText: "oops" }] }));
	expect(result).toContain("Diagnostics (settings.json):");
	expect(result).toContain("JSON parse failed");
	enabled = false;
	expect(await save()).toBe("Successfully wrote to settings.json");
});
