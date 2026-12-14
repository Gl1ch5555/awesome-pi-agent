import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { extname, join, relative } from "node:path";
import type { Model, Usage } from "@earendil-works/pi-ai";
import { getAgentDir } from "../config.ts";
import { outlinePath } from "./code-outline.ts";
import type { ModelRuntime } from "./model-runtime.ts";
import type { SettingsManager } from "./settings-manager.ts";

export type ArchitectCustomPromptKind = "improver" | "advisor";

export function getArchitectCustomPromptsDir(agentDir: string = getAgentDir()): string {
	return join(agentDir, "architect");
}

export function getArchitectCustomPromptPath(
	kind: ArchitectCustomPromptKind,
	agentDir: string = getAgentDir(),
): string {
	return join(getArchitectCustomPromptsDir(agentDir), `${kind}.md`);
}

export function readArchitectCustomPrompt(
	kind: ArchitectCustomPromptKind,
	agentDir: string = getAgentDir(),
): string {
	const filePath = getArchitectCustomPromptPath(kind, agentDir);
	if (!existsSync(filePath)) return "";
	try {
		return readFileSync(filePath, "utf8").trim();
	} catch {
		return "";
	}
}

export function writeArchitectCustomPrompt(
	kind: ArchitectCustomPromptKind,
	content: string,
	agentDir: string = getAgentDir(),
): string {
	const filePath = getArchitectCustomPromptPath(kind, agentDir);
	const trimmed = content.trim();
	if (!trimmed) {
		if (existsSync(filePath)) {
			try {
				rmSync(filePath, { force: true });
			} catch {
				// ignore
			}
		}
		return filePath;
	}
	mkdirSync(getArchitectCustomPromptsDir(agentDir), { recursive: true });
	writeFileSync(filePath, `${trimmed}\n`, "utf8");
	return filePath;
}

function appendCustomInstructions(basePrompt: string, custom: string): string {
	const trimmed = custom.trim();
	if (!trimmed) return basePrompt;
	return `${basePrompt}\n\nAdditional user instructions (apply these on top of the rules above):\n${trimmed}`;
}

const IGNORED_DIRS = new Set([
	".git",
	"node_modules",
	"dist",
	"build",
	"out",
	".next",
	".nuxt",
	".godot",
	".import",
	"coverage",
	"target",
	"__pycache__",
	".venv",
	"venv",
	".cache",
]);

const ASSET_CATEGORIES: Array<{ label: string; exts: Set<string> }> = [
	{ label: "Audio", exts: new Set([".wav", ".ogg", ".mp3", ".flac", ".aac", ".m4a"]) },
	{ label: "Textures", exts: new Set([".png", ".jpg", ".jpeg", ".webp", ".tga", ".bmp", ".svg", ".dds", ".ktx2"]) },
	{ label: "HDR/Env", exts: new Set([".hdr", ".exr"]) },
	{ label: "Scenes", exts: new Set([".tscn", ".scn", ".escn", ".unity", ".prefab"]) },
	{
		label: "3D/Materials/Shaders",
		exts: new Set([".glb", ".gltf", ".fbx", ".obj", ".dae", ".blend", ".tres", ".res", ".material", ".gdshader", ".shader", ".glsl", ".wgsl"]),
	},
	{ label: "Fonts/Data", exts: new Set([".ttf", ".otf", ".woff2", ".csv", ".cfg", ".ini"]) },
];

function detectProjectStack(cwd: string): string[] {
	const stack: string[] = [];

	const godotFile = join(cwd, "project.godot");
	if (existsSync(godotFile)) {
		try {
			const raw = readFileSync(godotFile, "utf8");
			const name = raw.match(/^config\/name="([^"]+)"/m)?.[1];
			const features = raw.match(/^config\/features=PackedStringArray\(([^)]+)\)/m)?.[1];
			const mainScene = raw.match(/^run\/main_scene="([^"]+)"/m)?.[1];
			const parts = ["Godot Engine"];
			if (name) parts.push(`name="${name}"`);
			if (features) parts.push(`features=[${features}]`);
			if (mainScene) parts.push(`main_scene=${mainScene}`);
			stack.push(parts.join(" | "));
		} catch {
			stack.push("Godot Engine (project.godot)");
		}
	}

	const pkgFile = join(cwd, "package.json");
	if (existsSync(pkgFile)) {
		try {
			const pkg = JSON.parse(readFileSync(pkgFile, "utf8")) as {
				name?: string;
				dependencies?: Record<string, string>;
				devDependencies?: Record<string, string>;
			};
			const deps = [...Object.keys(pkg.dependencies ?? {}), ...Object.keys(pkg.devDependencies ?? {})].slice(0, 20);
			stack.push(`Node/JS${pkg.name ? ` (${pkg.name})` : ""}: ${deps.length > 0 ? deps.join(", ") : "no deps"}`);
		} catch {
			stack.push("Node/JS (package.json)");
		}
	}

	if (existsSync(join(cwd, "Cargo.toml"))) stack.push("Rust (Cargo.toml)");
	if (existsSync(join(cwd, "pyproject.toml"))) stack.push("Python (pyproject.toml)");
	else if (existsSync(join(cwd, "requirements.txt"))) stack.push("Python (requirements.txt)");
	if (existsSync(join(cwd, "go.mod"))) stack.push("Go (go.mod)");
	if (existsSync(join(cwd, "CMakeLists.txt"))) stack.push("C/C++ (CMakeLists.txt)");
	if (existsSync(join(cwd, "index.html")) && !existsSync(pkgFile)) stack.push("Static Web (index.html)");

	if (stack.length === 0) {
		stack.push("Generic / Uninitialized project");
	}
	return stack;
}

function scanProjectAssets(cwd: string, maxAssets = 240, maxDepth = 5): Map<string, string[]> {
	const grouped = new Map<string, string[]>();
	let total = 0;

	const walk = (dir: string, depth: number): void => {
		if (depth > maxDepth || total >= maxAssets) return;
		let entries;
		try {
			entries = readdirSync(dir, { withFileTypes: true });
		} catch {
			return;
		}
		entries.sort((a, b) => a.name.localeCompare(b.name));
		for (const entry of entries) {
			if (total >= maxAssets) break;
			if (entry.name.startsWith(".")) continue;
			const full = join(dir, entry.name);
			if (entry.isDirectory()) {
				if (!IGNORED_DIRS.has(entry.name)) {
					walk(full, depth + 1);
				}
			} else if (entry.isFile()) {
				const ext = extname(entry.name).toLowerCase();
				const cat = ASSET_CATEGORIES.find((c) => c.exts.has(ext));
				if (cat) {
					const rel = relative(cwd, full).replace(/\\/g, "/");
					const list = grouped.get(cat.label) ?? [];
					list.push(rel);
					grouped.set(cat.label, list);
					total++;
				}
			}
		}
	};

	walk(cwd, 0);
	return grouped;
}

const PROJECT_INSTRUCTION_CANDIDATES = [
	"AGENTS.override.md",
	"AGENTS.md",
	"AGENTS.MD",
	"CLAUDE.md",
	".claude/CLAUDE.md",
	"GEMINI.md",
];

function readCompactProjectInstructions(cwd: string, maxChars = 3000): { file: string; content: string } | undefined {
	if (maxChars <= 0) return undefined;
	for (const rel of PROJECT_INSTRUCTION_CANDIDATES) {
		const full = join(cwd, rel);
		if (!existsSync(full)) continue;
		try {
			const st = statSync(full);
			if (!st.isFile() || st.size === 0) continue;
			const raw = readFileSync(full, "utf8").trim();
			if (!raw) continue;
			if (raw.length <= maxChars) {
				return { file: rel, content: raw };
			}
			const head = Math.floor(maxChars * 0.7);
			const tail = Math.max(0, maxChars - head - 32);
			const compact = `${raw.slice(0, head)}\n... (truncated)\n${tail > 0 ? raw.slice(-tail) : ""}`;
			return { file: rel, content: compact };
		} catch {
			// skip unreadable
		}
	}
	return undefined;
}

function readCompactPlanSummary(cwd: string, maxChars = 1500): string | undefined {
	if (maxChars <= 0) return undefined;
	const full = join(cwd, "PLAN.md");
	if (!existsSync(full)) return undefined;
	try {
		const st = statSync(full);
		if (!st.isFile() || st.size === 0) return undefined;
		const raw = readFileSync(full, "utf8").trim();
		if (!raw) return undefined;
		return raw.length <= maxChars ? raw : `${raw.slice(0, maxChars)}\n... (PLAN.md truncated)`;
	} catch {
		return undefined;
	}
}

export function formatRecentConversationForArchitect(
	messages: ReadonlyArray<{ role?: string; content?: unknown }> | undefined,
	maxMessages = 4,
	maxPerMessageChars = 350,
): string {
	if (!messages || messages.length === 0) return "";
	const turns: string[] = [];
	for (let i = messages.length - 1; i >= 0 && turns.length < maxMessages; i--) {
		const msg = messages[i];
		if (!msg || (msg.role !== "user" && msg.role !== "assistant")) continue;
		let text = "";
		if (typeof msg.content === "string") {
			text = msg.content;
		} else if (Array.isArray(msg.content)) {
			text = msg.content
				.filter((b): b is { type: string; text: string } => Boolean(b && b.type === "text" && typeof b.text === "string"))
				.map((b) => b.text)
				.join(" ");
		}
		if (msg.role === "user") {
			const specIdx = text.indexOf("\n\n[Architect specification (");
			if (specIdx !== -1) {
				text = text.slice(0, specIdx).replace(/^\[Original request\]\s*/i, "");
			}
		}
		text = text.replace(/\s+/g, " ").trim();
		if (!text) continue;
		if (text.length > maxPerMessageChars) {
			text = `${text.slice(0, maxPerMessageChars - 1)}…`;
		}
		turns.unshift(`${msg.role}: ${text}`);
	}
	return turns.join("\n");
}

export function collectProjectContextForArchitect(
	cwd: string,
	options: {
		maxOutlineChars?: number;
		includeAssets?: boolean;
		maxInstructionsChars?: number;
		includePlanSummary?: boolean;
	} = {},
): string {
	const maxOutlineChars = options.maxOutlineChars ?? 12_000;
	const includeAssets = options.includeAssets ?? true;
	const maxInstructionsChars = options.maxInstructionsChars ?? 3000;

	const sections: string[] = [];
	sections.push(`Working directory: ${cwd.replace(/\\/g, "/")}`);
	sections.push(`Stack / Engine:\n${detectProjectStack(cwd).map((s) => `- ${s}`).join("\n")}`);

	const instructions = readCompactProjectInstructions(cwd, maxInstructionsChars);
	if (instructions) {
		sections.push(`Project Instructions (${instructions.file}):\n${instructions.content}`);
	}

	if (includeAssets) {
		const assets = scanProjectAssets(cwd);
		if (assets.size > 0) {
			const assetLines: string[] = [];
			for (const [label, files] of assets.entries()) {
				const shown = files.slice(0, 60);
				const suffix = files.length > shown.length ? `, ... (+${files.length - shown.length} more)` : "";
				assetLines.push(`- ${label} (${files.length}): ${shown.join(", ")}${suffix}`);
			}
			sections.push(`Project Assets (exact relative paths):\n${assetLines.join("\n")}`);
		} else {
			sections.push("Project Assets: (none detected)");
		}
	}

	try {
		let mapText = outlinePath(".", cwd, { maxFiles: 45, maxDepth: 4, maxSymbolsPerFile: 16 });
		if (mapText.length > maxOutlineChars) {
			mapText = `${mapText.slice(0, maxOutlineChars)}\n... (code map truncated)`;
		}
		sections.push(`Code Map (zero-token outline):\n${mapText}`);
	} catch {
		sections.push("Code Map: (unavailable)");
	}

	if (options.includePlanSummary) {
		const planSummary = readCompactPlanSummary(cwd, 1500);
		if (planSummary) {
			sections.push(`Active PLAN.md (follow if relevant):\n${planSummary}`);
		}
	} else if (existsSync(join(cwd, "PLAN.md"))) {
		try {
			const st = statSync(join(cwd, "PLAN.md"));
			if (st.isFile()) {
				sections.push(`Note: Existing PLAN.md (${st.size} bytes) is present in project root and will be replaced.`);
			}
		} catch {
			// ignore
		}
	}

	return sections.join("\n\n");
}

export function resolveArchitectModel(
	modelRuntime: Pick<ModelRuntime, "getAvailableSnapshot">,
	settingsManager: Pick<SettingsManager, "getArchitectSettings">,
): { model?: Model<any>; modelId?: string; error?: string } {
	const ref = settingsManager.getArchitectSettings().model.trim();
	if (!ref) {
		return {
			error: "Architect model is not configured. Open /settings -> Architect model to select one from your connected providers.",
		};
	}

	const available = modelRuntime.getAvailableSnapshot();
	const lower = ref.toLowerCase();
	const exact = available.find((m) => `${m.provider}/${m.id}`.toLowerCase() === lower);
	if (exact) {
		return { model: exact, modelId: `${exact.provider}/${exact.id}` };
	}

	const byId = available.find((m) => m.id.toLowerCase() === lower);
	if (byId) {
		return { model: byId, modelId: `${byId.provider}/${byId.id}` };
	}

	return {
		error: `Architect model "${ref}" is not available among connected providers. Update it in /settings -> Architect model.`,
	};
}

export async function callArchitectPlainText(
	modelRuntime: Pick<ModelRuntime, "completeSimple">,
	model: Model<any>,
	systemPrompt: string,
	userPrompt: string,
	signal?: AbortSignal,
	onUsage?: (usage: Usage) => void,
): Promise<string> {
	// Strictly plain-text request without any `tools` in context (compatible with Google AI Mode / text-only proxies).
	const response = await modelRuntime.completeSimple(
		model,
		{
			systemPrompt,
			messages: [
				{
					role: "user",
					content: [{ type: "text", text: userPrompt }],
					timestamp: Date.now(),
				},
			],
		},
		{
			signal,
			reasoning: model.reasoning ? "high" : undefined,
		},
	);

	if (response.usage) onUsage?.(response.usage);
	if (response.stopReason === "error") {
		throw new Error(response.errorMessage || "Architect model request failed");
	}

	const text = response.content
		.filter((part): part is { type: "text"; text: string } => part.type === "text" && typeof part.text === "string")
		.map((part) => part.text)
		.join("\n")
		.trim();

	if (!text) {
		throw new Error("Architect model returned an empty response");
	}

	return text;
}

function stripOuterMarkdownFence(text: string): string {
	const trimmed = text.trim();
	const match = trimmed.match(/^```(?:markdown|md)?\s*\n([\s\S]*?)\n```\s*$/i);
	return match ? match[1]!.trim() : trimmed;
}

export async function runArchitectPlan(options: {
	task: string;
	cwd: string;
	agentDir?: string;
	modelRuntime: Pick<ModelRuntime, "getAvailableSnapshot" | "completeSimple">;
	settingsManager: Pick<SettingsManager, "getArchitectSettings">;
	signal?: AbortSignal;
	onUsage?: (usage: Usage) => void;
	onStage?: (stage: "scanning" | "requesting", modelId?: string) => void;
}): Promise<{ planPath: string; planContent: string; preview: string; modelId: string }> {
	const task = options.task.trim();
	if (!task) {
		throw new Error("Usage: /architect <task description>");
	}

	const resolved = resolveArchitectModel(options.modelRuntime, options.settingsManager);
	if (!resolved.model || !resolved.modelId) {
		throw new Error(resolved.error ?? "Architect model is not configured");
	}

	options.onStage?.("scanning", resolved.modelId);
	const projectContext = collectProjectContextForArchitect(options.cwd);

	const customAdvisor = readArchitectCustomPrompt("advisor", options.agentDir);
	const systemPrompt = appendCustomInstructions(
		[
			"You are a senior software/game architect producing a concrete, zero-fluff PLAN.md for a local coding model.",
			"CRITICAL: This is a ONE-SHOT, single-turn request. You have ONE chance to respond — there is NO interactive conversation and the user CANNOT reply.",
			"FORBIDDEN: Do NOT ask clarifying questions, do NOT say 'please specify', do NOT offer options to choose from, and do NOT write greetings, meta-commentary, or external URLs/links.",
			"If any requirement is underspecified, make the best practical engineering decision yourself and commit to it in PLAN.md.",
			"Rules:",
			"- Output ONLY clean Markdown for PLAN.md.",
			"- Do NOT invent file or asset paths. Reference ONLY exact asset paths listed in Project Assets or new paths you explicitly define in the File/Scene Structure.",
			"- Be specific so a smaller local coding model can implement everything step by step without guessing:",
			"  1. Goal & Architecture Overview (concise)",
			"  2. File & Scene Structure (exact paths)",
			"  3. Assets Mapping (exact paths to sounds, textures, HDRs, scenes, models)",
			"  4. Key Data Structures, Formulas, Signals & Contracts",
			"  5. Ordered Implementation Steps (numbered, atomic)",
			"  6. Verification Checklist (exact commands, diagnostics, or runtime checks)",
		].join("\n"),
		customAdvisor,
	);

	const userPrompt = `[ONE-SHOT ARCHITECT PLAN REQUEST — OUTPUT ONLY PLAN.MD, DO NOT ASK QUESTIONS]\n\nTask:\n${task}\n\n${projectContext}`;
	options.onStage?.("requesting", resolved.modelId);
	const rawPlan = await callArchitectPlainText(
		options.modelRuntime,
		resolved.model,
		systemPrompt,
		userPrompt,
		options.signal,
		options.onUsage,
	);
	const planContent = `${stripOuterMarkdownFence(rawPlan)}\n`;
	const planPath = join(options.cwd, "PLAN.md");
	writeFileSync(planPath, planContent, "utf8");

	const previewLines = planContent
		.split(/\r?\n/)
		.filter((line) => line.trim().length > 0)
		.slice(0, 12);
	const preview = previewLines.join("\n");

	return {
		planPath,
		planContent,
		preview,
		modelId: resolved.modelId,
	};
}

export async function improvePromptWithArchitect(options: {
	userPrompt: string;
	cwd: string;
	agentDir?: string;
	modelRuntime: Pick<ModelRuntime, "getAvailableSnapshot" | "completeSimple">;
	settingsManager: Pick<SettingsManager, "getArchitectSettings">;
	recentMessages?: ReadonlyArray<{ role?: string; content?: unknown }>;
	signal?: AbortSignal;
	onUsage?: (usage: Usage) => void;
}): Promise<{ improved: boolean; text: string; modelId?: string; reason?: string }> {
	const raw = options.userPrompt.trim();
	if (!raw) return { improved: false, text: options.userPrompt, reason: "empty" };

	const resolved = resolveArchitectModel(options.modelRuntime, options.settingsManager);
	if (!resolved.model || !resolved.modelId) {
		return { improved: false, text: options.userPrompt, reason: resolved.error ?? "not-configured" };
	}

	const projectContext = collectProjectContextForArchitect(options.cwd, {
		maxOutlineChars: 4500,
		maxInstructionsChars: 2500,
		includeAssets: true,
		includePlanSummary: true,
	});
	const recent = formatRecentConversationForArchitect(options.recentMessages);
	const recentSection = recent ? `\n\nRecent conversation (for context):\n${recent}` : "";

	const customImprover = readArchitectCustomPrompt("improver", options.agentDir);
	const systemPrompt = appendCustomInstructions(
		[
			"You are a principal software/game architect and senior engineer preparing a detailed, self-contained execution brief for a much smaller, weaker local coding model.",
			"The local model has limited world knowledge and easily makes subtle architectural, API, math, and lifecycle mistakes. Your job is to transfer your full engineering experience so it can execute cleanly on the first try.",
			"CRITICAL: This is a ONE-SHOT, single-turn prompt rewrite. You have ONE chance — there is NO follow-up turn and nobody can answer questions.",
			"FORBIDDEN: Do NOT ask clarifying questions, do NOT ask the user what they want, do NOT say 'I need more info', and do NOT add conversational filler, greetings, or meta-commentary.",
			"If the user's request is short or vague (but is a real coding, build, debug, or design task), immediately make smart, production-grade default engineering decisions yourself and commit to them.",
			"If the user's message is ONLY a greeting, casual small talk, or a simple conversational question with no coding/engineering task, keep the rewritten prompt brief and natural (do NOT force heavy architecture, file trees, or pitfall sections where they make no sense).",
			"Do NOT invent file or asset paths. Reference ONLY exact paths listed in Project Assets / Code Map or new paths you explicitly define.",
			"",
			"CONTEXT ECONOMY: Keep it high-signal and scannable (dense bullets, no conversational filler, no boilerplate, no pasting full existing files), but do NOT skimp on crucial engineering details, formulas, APIs, or pitfalls — give the weak model everything it needs to avoid mistakes. For simple greetings or trivial messages, keep it to 1–2 short lines.",
			"",
			"For any coding, architecture, debugging, or implementation task, structure the rewritten prompt with these concrete sections (in the user's language):",
			"1. **Task & Smart Architectural Decisions** — clear goal and concrete technical choices resolved upfront (2–4 bullets).",
			"2. **Best Practices & How to Implement It Properly** — high-signal domain knowledge: optimal architecture, exact APIs/hooks/methods for this stack/version, key formulas/algorithms, and state/lifecycle flow (concise bullets).",
			"3. **Files, Scenes & Exact Asset Paths** — exact files to create/modify and exact relative paths to real project assets.",
			"4. **Mistakes to Avoid (Pitfalls & Anti-Patterns)** — compact 1-line warnings (`Pitfall -> How to avoid`) for specific bugs the local model could make on THIS task/stack (wrong APIs/versions, frame-rate/async/race traps, missing wiring/exports, edge cases, silent failures).",
			"5. **Ordered Implementation Steps & Verification** — short numbered steps and exact verification commands/checks.",
			"",
			"Output ONLY the final improved prompt text in the user's language, ready to be executed directly by the local coding model.",
		].join("\n"),
		customImprover,
	);

	const userMessage = `[ONE-SHOT PROMPT REWRITE — DO NOT ASK QUESTIONS, OUTPUT ONLY THE IMPROVED EXECUTABLE PROMPT]\n\nUser request:\n${raw}${recentSection}\n\n${projectContext}`;
	const rawImprovedText = await callArchitectPlainText(
		options.modelRuntime,
		resolved.model,
		systemPrompt,
		userMessage,
		options.signal,
		options.onUsage,
	);
	const MAX_IMPROVED_CHARS = 8000;
	const improvedText =
		rawImprovedText.length <= MAX_IMPROVED_CHARS
			? rawImprovedText
			: `${rawImprovedText.slice(0, MAX_IMPROVED_CHARS).replace(/\n[^\n]*$/, "").trimEnd()}\n... (truncated for context budget)`;

	return {
		improved: true,
		text: improvedText,
		modelId: resolved.modelId,
	};
}

export async function consultArchitect(options: {
	question: string;
	context?: string;
	cwd: string;
	agentDir?: string;
	modelRuntime: Pick<ModelRuntime, "getAvailableSnapshot" | "completeSimple">;
	settingsManager: Pick<SettingsManager, "getArchitectSettings">;
	signal?: AbortSignal;
	onUsage?: (usage: Usage) => void;
}): Promise<{ answer: string; modelId: string }> {
	const question = options.question.trim();
	if (!question) {
		throw new Error("Question cannot be empty");
	}

	const resolved = resolveArchitectModel(options.modelRuntime, options.settingsManager);
	if (!resolved.model || !resolved.modelId) {
		throw new Error(resolved.error ?? "Architect model is not configured");
	}

	const projectContext = collectProjectContextForArchitect(options.cwd, {
		maxOutlineChars: 4000,
		includeAssets: false,
	});

	const customAdvisor = readArchitectCustomPrompt("advisor", options.agentDir);
	const systemPrompt = appendCustomInstructions(
		[
			"You are a senior software/game architect advising a local coding model.",
			"CRITICAL: This is a ONE-SHOT request. Answer directly — NEVER ask clarifying questions.",
			"Provide exact formulas, APIs, file/scene patterns, and pitfalls to avoid. No fluff, no external links.",
		].join("\n"),
		customAdvisor,
	);

	const parts = [`Question:\n${question}`];
	if (options.context?.trim()) {
		parts.push(`Context from coding agent:\n${options.context.trim()}`);
	}
	parts.push(projectContext);

	const answer = await callArchitectPlainText(
		options.modelRuntime,
		resolved.model,
		systemPrompt,
		parts.join("\n\n"),
		options.signal,
		options.onUsage,
	);

	return {
		answer,
		modelId: resolved.modelId,
	};
}
