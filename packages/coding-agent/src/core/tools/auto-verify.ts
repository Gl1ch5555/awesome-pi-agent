import { execFile } from "node:child_process";
import { basename, dirname, extname } from "node:path";

const MAX_BYTES = 256 * 1024;
const PYTHON_CHECK = `import sys
try:
    compile(sys.stdin.buffer.read(), '<input>', 'exec')
except SyntaxError as e:
    sys.exit('line %s: %s' % (e.lineno, e.msg))`;
const TS_CHECK = `const {stripTypeScriptTypes} = require('node:module');
if (!stripTypeScriptTypes) process.exit(3);
try { stripTypeScriptTypes(require('node:fs').readFileSync(0,'utf8'), {mode:'transform'}); }
catch (e) { console.error(e.message); process.exitCode = 1; }`;

function guidance(path: string): string {
	if (/(?:^|[/\\._-])(?:api|routes?|controllers?|handlers?|endpoints?|server)(?:[/\\._-]|$)/i.test(path))
		return "API not exercised: send valid and invalid requests in a test environment; compare status and response body with the contract.";
	if (/\.(?:[jt]sx|html?|css|scss|vue|svelte|astro)$|[/\\](?:ui|views|components|pages|frontend)[/\\]/i.test(path))
		return "UI not exercised: open the changed view in a browser at mobile and desktop widths, try the affected interaction and inspect the console.";
	return "Behavior not checked: compare a normal case and a boundary or error case with their expected outputs.";
}

// Only fixed parser invocations. Never resolve a binary from PATH, pass a project
// path as an argument, inherit startup hooks or execute the submitted source.
function parser(cmd: string, args: string[], content: string): Promise<string> {
	return new Promise((resolve) => {
		const child = execFile(
			cmd,
			args,
			{ cwd: dirname(cmd), env: {}, timeout: 2000, killSignal: "SIGKILL", maxBuffer: 8192, windowsHide: true },
			(error, _stdout, stderr) => {
				if (!error) return resolve("passed");
				if (error.killed) return resolve("skipped: checker timed out or exceeded output limit");
				if (error.code !== 1 && error.code !== 2) return resolve("skipped: checker unavailable or interrupted");
				const lines = stderr.trim().split(/\r?\n/);
				const syntax = lines.find((line) => line.startsWith("SyntaxError:"));
				resolve(`failed: ${syntax ? `${lines[0]} ${syntax}` : lines[0] || "syntax error"}`);
			},
		);
		child.stdin?.on("error", () => resolve("skipped: checker input unavailable"));
		child.stdin?.end(content);
	});
}

async function check(ext: string, content: string): Promise<string> {
	if (content.length > MAX_BYTES || Buffer.byteLength(content) > MAX_BYTES) return "skipped: size exceeds 256 KiB";
	if (ext === ".json" || ext === ".jsonl" || ext === ".ndjson") {
		const label = ext === ".json" ? "JSON parse" : "JSON Lines parse";
		let line = 0;
		try {
			if (ext === ".json") JSON.parse(content);
			else {
				const rows = content.split("\n");
				if (rows.at(-1) === "") rows.pop();
				for (const row of rows) {
					line++;
					JSON.parse(row);
				}
			}
			return `${label} passed`;
		} catch (error) {
			return `${label} failed: ${line ? `line ${line}: ` : ""}${error instanceof Error ? error.message : "invalid JSON"}`;
		}
	}
	if (ext === ".py" || ext === ".pyi" || ext === ".pyw")
		return `Python syntax ${await parser("/usr/bin/python3", ["-I", "-S", "-B", "-c", PYTHON_CHECK], content)}`;
	if (ext === ".sh" || ext === ".bash")
		return `Bash syntax ${await parser("/bin/bash", ["--noprofile", "--norc", "-n"], content)}`;
	// A compiled Bun agent is not the Node CLI.
	if (/^node(?:\.exe)?$/i.test(basename(process.execPath)) && !process.versions.bun) {
		if ([".ts", ".mts", ".cts"].includes(ext))
			return `TypeScript syntax ${await parser(process.execPath, ["--no-warnings", "-e", TS_CHECK], content)}`;
		if ([".js", ".cjs", ".mjs"].includes(ext)) {
			const args = ["--check"];
			if (ext !== ".js") args.push(`--input-type=${ext === ".mjs" ? "module" : "commonjs"}`);
			return `JavaScript syntax ${await parser(process.execPath, args, content)}`;
		}
	}
	return "skipped: no safe parser available";
}

export async function autoVerifyFile(path: string, content: string): Promise<string> {
	const result = await check(extname(path).toLowerCase(), content);
	const detail = result.slice(0, 320).replace(/\s+/g, " ");
	const header = result.includes(" failed:") ? `Diagnostics (${basename(path)}):\n  ` : "";
	return `${header}Auto-verification: ${detail}. ${guidance(path)}`;
}
