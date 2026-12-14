import { APP_NAME } from "../config.ts";
import type { SourceInfo } from "./source-info.ts";

export type SlashCommandSource = "extension" | "prompt" | "skill";

export interface SlashCommandInfo {
	name: string;
	description?: string;
	source: SlashCommandSource;
	sourceInfo: SourceInfo;
}

export interface BuiltinSlashCommand {
	name: string;
	description: string;
	argumentHint?: string;
}

export const BUILTIN_SLASH_COMMANDS: ReadonlyArray<BuiltinSlashCommand> = [
	{ name: "settings", description: "Open settings menu" },
	{ name: "providers", description: "Manage custom LLM providers and fetch /v1/models" },
	{ name: "voice", description: "Toggle or configure voice input (Groq Whisper)" },
	{
		name: "memory",
		description: "Inspect, review, or clear saved project & global memory",
		argumentHint: "[review [focus] | clear project|memory|user]",
	},
	{ name: "sync", description: "Cloud sync (login, push, pull settings, API keys, models, skills)" },
	{ name: "web", description: "Start, stop, or inspect the parallel localhost Web UI", argumentHint: "[start | stop | status]" },
	{ name: "update", description: "Check and install updates from GitHub" },
	{ name: "model", description: "Select model (opens selector UI)", argumentHint: "<provider/model>" },
	{ name: "swap", description: "Switch to previous recently used model" },
	{ name: "map", description: "Show zero-token symbol outline of a file or directory", argumentHint: "[path]" },
	{
		name: "architect",
		description: "Plan with architect model -> PLAN.md -> implement with active model",
		argumentHint: "<task>",
	},
	{ name: "tree", description: "Navigate session tree (switch branches)" },
	{ name: "thinking", description: "Set thinking level", argumentHint: "<level>" },
	{ name: "scoped-models", description: "Enable/disable models for Ctrl+P cycling" },
	{ name: "export", description: "Export session (HTML default, or specify path: .html/.jsonl)" },
	{ name: "import", description: "Import a JSONL session, preserving its ID and working directory" },
	{ name: "share", description: "Share session via a Radius artifact or a GitHub gist" },
	{ name: "bug", description: "Report a bug to the Pi developers", argumentHint: "<description>" },
	{ name: "copy", description: "Copy last agent message to clipboard" },
	{ name: "screenshot", description: "Attach the latest screenshot from device storage" },
	{ name: "name", description: "Set session display name" },
	{ name: "usage", description: "Show token breakdown, cache, speed and costs" },
	{ name: "session", description: "Show session info and stats" },
	{ name: "changelog", description: "Show changelog entries" },
	{ name: "hotkeys", description: "Show all keyboard shortcuts" },
	{ name: "fork", description: "Create a new fork from a previous user message" },
	{ name: "clone", description: "Duplicate the current session at the current position" },
	{ name: "trust", description: "Save project trust decision for future sessions" },
	{ name: "login", description: "Configure provider authentication", argumentHint: "<provider>" },
	{ name: "logout", description: "Remove provider authentication" },
	{ name: "new", description: "Start a new session" },
	{ name: "compact", description: "Manually compact the session context" },
	{ name: "resume", description: "Resume another session" },
	{ name: "project", description: "Switch to or add a project directory", argumentHint: "<path>" },
	{ name: "detach", description: "Detach from a live Web UI session" },
	{ name: "reload", description: "Reload keybindings, extensions, skills, prompts, themes, and context files" },
	{ name: "quit", description: `Quit ${APP_NAME}` },
];
