import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import type { AgentTool, StreamFn, ThinkingLevel } from "@earendil-works/pi-agent-core";
import {
	type AssistantMessage,
	contentText,
	getCurrentSystemMessage,
	type Message,
	type Model,
	normalizeContext,
	type SimpleStreamOptions,
	type Tool,
	type ToolCall,
	type ToolResultMessage,
	type UserMessage,
} from "@earendil-works/pi-ai";
import { markSkipCacheWarmer } from "./cache-warmer.ts";
import { formatMemoryPromptSection } from "./memory-store.ts";
import type { MemoryReviewMode } from "./settings-schema.ts";

const MAX_REVIEW_ITERATIONS = 4;
const DIGEST_TAIL_MESSAGES = 24;

const DIGEST_REVIEW_SYSTEM_PROMPT =
	"You are a background self-improvement reviewer. Keep project knowledge up to date in `<cwd>/AGENTS.md` (via read/edit/write on AGENTS.md only), save durable global/user facts via `memory`, and only create/patch global skills via `skill_manage` for rare universal cross-project workflows. If nothing is worth saving, reply 'Nothing to save.' and stop.";

export function buildMemoryReviewPrompt(options: {
	cwd: string;
	agentDir: string;
	focus?: string;
	includeSnapshot?: boolean;
	allowSkillManage?: boolean;
	allowAgentsMd?: boolean;
}): string {
	const agentsMdPath = resolve(options.cwd, "AGENTS.md");
	const agentsMdExists = existsSync(agentsMdPath);
	const agentsBlock = options.allowAgentsMd
		? [
				`PRIMARY PROJECT STORE — \`${agentsMdPath.replace(/\\/g, "/")}\` (${agentsMdExists ? "exists" : "not created yet"}):`,
				"  • Store project architecture, key files, build/test/deploy/lint commands, conventions, and repo-specific pitfalls in `AGENTS.md` inside the project root — NOT as global skills.",
				agentsMdExists
					? "  • `AGENTS.md` already exists: `read` it first if not already in context, then keep it concise and up to date with `edit` or `write` whenever project facts changed."
					: "  • If this conversation revealed real project structure, commands, or pitfalls worth remembering for future sessions in this folder, create `AGENTS.md` with `write`.",
				"  • `write`/`edit` in this review are strictly limited to `<cwd>/AGENTS.md`.",
				"",
			].join("\n")
		: "";

	const routingBlock = [
		...(agentsBlock ? [agentsBlock] : []),
		"MEMORY STORES (`memory` tool) — pick ONE store per fact, never duplicate `AGENTS.md`:",
		"  • project (memory tool, target='project'): only a short 1-2 line pointer/summary if useful for cross-project lookup (never duplicate `AGENTS.md`).",
		"  • memory (memory tool, target='memory'): facts about the global ENVIRONMENT you operate in — cross-project paths, services, endpoints, and tool quirks.",
		"  • user (memory tool, target='user'): who the user is — persona, preferences, communication and work style, personal details they revealed, and standing expectations.",
		"",
		"Save only facts GROUNDED in this conversation — a user message or tool result you can point to. Never infer the user's traits, skill level, role, mood or preferences from topic, tone or tools used, and never turn a one-off request into a standing preference unless the user marked it general ('always', 'from now on', 'remember', 'всегда', 'запомни') or stated a standing like/dislike. Write entries as declarative facts ('User prefers concise responses'), not directives ('Always respond concisely'), with no dates or session logs.",
	].join("\n");

	const allowedTools = [
		"`memory`",
		...(options.allowAgentsMd ? ["`read`/`edit`/`write` (ONLY on `<cwd>/AGENTS.md` or `SKILL.md`)"] : []),
		...(options.allowSkillManage ? ["`skill_manage`"] : []),
	];
	const allowedList = allowedTools.join(", ");
	const skillBlock = options.allowSkillManage
		? [
				"",
				"GLOBAL SKILLS (`skill_manage` tool — RARE, universal workflows ONLY):",
				"  • NEVER create a global skill for project-specific workflows or single-repo fixes (put those in `<cwd>/AGENTS.md`).",
				"  • Only create/update a global skill if the workflow is genuinely universal and reusable across unrelated projects.",
				"  • ALWAYS check existing `<available_skills>` first and `patch` an existing skill if one covers the topic — never create duplicate or overlapping global skills.",
			].join("\n")
		: "";

	const parts = [
		"Review the conversation above and update persistent memory/skills only if something genuinely durable stands out.",
		"",
		routingBlock,
		...(skillBlock ? [skillBlock] : []),
	];

	if (options.includeSnapshot) {
		const snapshot = formatMemoryPromptSection({ cwd: options.cwd, agentDir: options.agentDir });
		parts.push("", "Current saved memory:", snapshot || "(empty)");
	}

	if (options.focus?.trim()) {
		parts.push("", `Focus requested by the user: ${options.focus.trim()}`);
	}

	parts.push(
		"",
		`You may ONLY call ${allowedList} during this review (other tools are disabled). Consolidate stale entries only if near the character budget. If nothing is worth saving, just say 'Nothing to save.' and stop without calling any tool.`,
	);

	return parts.join("\n");
}

function summarizeMessageText(message: Message): string {
	if (message.role === "user") {
		return typeof message.content === "string" ? message.content.trim() : contentText(message.content).trim();
	}
	if (message.role === "assistant") {
		return message.content
			.filter((block) => block.type === "text")
			.map((block) => block.text)
			.join(" ")
			.trim();
	}
	if (message.role === "toolResult") {
		return contentText(message.content).trim();
	}
	return "";
}

/**
 * Compact replay for digest mode: keep the recent `tail` non-system messages verbatim
 * (extended backward so it never starts on a `toolResult`) and collapse older turns into one
 * synthetic user-role digest.
 */
export function buildDigestMessages(messages: readonly Message[], tail = DIGEST_TAIL_MESSAGES): Message[] {
	const nonSystem = messages.filter((message) => message.role !== "system");
	if (nonSystem.length <= tail) {
		// Still ensure we don't start on an orphaned toolResult.
		let start = 0;
		while (start < nonSystem.length && nonSystem[start]?.role === "toolResult") {
			start++;
		}
		return nonSystem.slice(start);
	}

	let keepCount = tail;
	while (keepCount < nonSystem.length) {
		const firstKept = nonSystem[nonSystem.length - keepCount];
		if (!firstKept || firstKept.role !== "toolResult") break;
		keepCount++;
	}

	const older = nonSystem.slice(0, nonSystem.length - keepCount);
	const kept = nonSystem.slice(nonSystem.length - keepCount);
	if (older.length === 0) return kept;

	const lines: string[] = [];
	for (const message of older) {
		if (message.role === "user") {
			const text = summarizeMessageText(message).replace(/\s+/g, " ");
			if (text) lines.push(`USER: ${text.slice(0, 300)}`);
		} else if (message.role === "assistant") {
			const toolCalls = message.content.filter((b): b is ToolCall => b.type === "toolCall");
			if (toolCalls.length > 0) {
				lines.push(`ASSISTANT[tools: ${toolCalls.map((tc) => tc.name).join(", ")}]`);
			}
			const text = summarizeMessageText(message).replace(/\s+/g, " ");
			if (text) lines.push(`ASSISTANT: ${text.slice(0, 200)}`);
		}
	}

	if (lines.length === 0) return kept;

	const digestText =
		"[Earlier conversation digest — older turns summarised to bound review input tokens. Recent turns follow verbatim.]\n" +
		lines.join("\n");

	const digestMessage: UserMessage = {
		role: "user",
		content: [{ type: "text", text: digestText }],
		timestamp: Date.now(),
	};

	return [digestMessage, ...kept];
}

export interface RunMemoryReviewOptions {
	model: Model<any>;
	messages: readonly Message[];
	memoryTool: AgentTool<any>;
	skillManageTool?: AgentTool<any>;
	readTool?: AgentTool<any>;
	writeTool?: AgentTool<any>;
	editTool?: AgentTool<any>;
	cwd: string;
	agentDir: string;
	reviewMode: MemoryReviewMode;
	streamFn: StreamFn;
	thinkingLevel?: ThinkingLevel;
	apiKey?: string;
	headers?: Record<string, string>;
	env?: Record<string, string>;
	sessionId?: string;
	focus?: string;
	signal?: AbortSignal;
	maxIterations?: number;
}

export interface MemoryReviewResult {
	saved: boolean;
	changes: string[];
	responseText: string;
	aborted: boolean;
	usage: {
		input: number;
		output: number;
		cacheRead: number;
		cacheWrite: number;
	};
	error?: string;
}

function toMemoryToolDeclaration(tool: AgentTool<any>): Tool {
	return {
		name: tool.name,
		description: tool.description,
		parameters: tool.parameters,
		...(tool.constrainedSampling !== undefined ? { constrainedSampling: tool.constrainedSampling } : {}),
	};
}

export async function runMemoryReview(options: RunMemoryReviewOptions): Promise<MemoryReviewResult> {
	const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
	const changes: string[] = [];
	const maxIterations = options.maxIterations ?? MAX_REVIEW_ITERATIONS;

	if (options.signal?.aborted) {
		return { saved: false, changes, responseText: "", aborted: true, usage };
	}

	const hasSystemPrefix = getCurrentSystemMessage(options.messages) !== undefined;
	const useCachedPrefix = options.reviewMode === "auto" && hasSystemPrefix;

	const allowAgentsMd = Boolean(options.writeTool || options.editTool);
	const reviewUserMessage: UserMessage = {
		role: "user",
		content: [
			{
				type: "text",
				text: buildMemoryReviewPrompt({
					cwd: options.cwd,
					agentDir: options.agentDir,
					focus: options.focus,
					includeSnapshot: !useCachedPrefix,
					allowSkillManage: Boolean(options.skillManageTool),
					allowAgentsMd,
				}),
			},
		],
		timestamp: Date.now(),
	};

	let workingMessages: Message[];
	let digestSystemPrompt: string | undefined;
	let digestTools: Tool[] | undefined;

	if (useCachedPrefix) {
		workingMessages = [...options.messages, reviewUserMessage];
	} else {
		digestSystemPrompt = DIGEST_REVIEW_SYSTEM_PROMPT;
		digestTools = [
			toMemoryToolDeclaration(options.memoryTool),
			...(options.skillManageTool ? [toMemoryToolDeclaration(options.skillManageTool)] : []),
			...(options.readTool ? [toMemoryToolDeclaration(options.readTool)] : []),
			...(options.writeTool ? [toMemoryToolDeclaration(options.writeTool)] : []),
			...(options.editTool ? [toMemoryToolDeclaration(options.editTool)] : []),
		];
		workingMessages = [...buildDigestMessages(options.messages), reviewUserMessage];
	}

	let lastResponseText = "";

	for (let iter = 0; iter < maxIterations; iter++) {
		if (options.signal?.aborted) {
			return { saved: changes.length > 0, changes, responseText: lastResponseText, aborted: true, usage };
		}

		const context = useCachedPrefix
			? normalizeContext({ messages: workingMessages })
			: normalizeContext({
					systemPrompt: digestSystemPrompt,
					tools: digestTools,
					messages: workingMessages,
				});

		const streamOptions: SimpleStreamOptions & {
			headers?: Record<string, string>;
			env?: Record<string, string>;
		} = markSkipCacheWarmer({
			apiKey: options.apiKey,
			headers: options.headers,
			env: options.env,
			signal: options.signal,
			...(options.thinkingLevel && options.thinkingLevel !== "off" ? { reasoning: options.thinkingLevel } : {}),
			...(useCachedPrefix && options.sessionId ? { sessionId: options.sessionId } : {}),
		});

		let assistantMessage: AssistantMessage;
		try {
			const stream = await options.streamFn(options.model, context, streamOptions);
			assistantMessage = await stream.result();
		} catch (error) {
			if (options.signal?.aborted) {
				return { saved: changes.length > 0, changes, responseText: lastResponseText, aborted: true, usage };
			}
			return {
				saved: changes.length > 0,
				changes,
				responseText: lastResponseText,
				aborted: false,
				usage,
				error: error instanceof Error ? error.message : String(error),
			};
		}

		usage.input += assistantMessage.usage?.input ?? 0;
		usage.output += assistantMessage.usage?.output ?? 0;
		usage.cacheRead += assistantMessage.usage?.cacheRead ?? 0;
		usage.cacheWrite += assistantMessage.usage?.cacheWrite ?? 0;

		if (assistantMessage.stopReason === "aborted" || options.signal?.aborted) {
			return { saved: changes.length > 0, changes, responseText: lastResponseText, aborted: true, usage };
		}

		if (assistantMessage.stopReason === "error") {
			return {
				saved: changes.length > 0,
				changes,
				responseText: lastResponseText,
				aborted: false,
				usage,
				error: assistantMessage.errorMessage || "Memory review failed",
			};
		}

		lastResponseText = assistantMessage.content
			.filter((b) => b.type === "text")
			.map((b) => b.text)
			.join("\n")
			.trim();

		const toolCalls = assistantMessage.content.filter((b): b is ToolCall => b.type === "toolCall");
		if (toolCalls.length === 0) {
			break;
		}

		workingMessages.push(assistantMessage);

		const agentsMdTarget = resolve(options.cwd, "AGENTS.md");
		const skillsRoot = resolve(options.agentDir, "skills");
		const isAllowedReviewReadPath = (rawPath: unknown): boolean => {
			if (typeof rawPath !== "string" || !rawPath.trim()) return false;
			const resolvedPath = resolve(options.cwd, rawPath.trim());
			if (
				resolvedPath === agentsMdTarget ||
				resolvedPath === resolve(options.cwd, "AGENTS.override.md") ||
				resolvedPath === resolve(options.cwd, "CLAUDE.md")
			) {
				return true;
			}
			return resolvedPath.startsWith(skillsRoot + "/") || resolvedPath.startsWith(skillsRoot + "\\");
		};
		const isAllowedReviewWritePath = (rawPath: unknown): boolean => {
			if (typeof rawPath !== "string" || !rawPath.trim()) return false;
			return resolve(options.cwd, rawPath.trim()) === agentsMdTarget;
		};

		for (const toolCall of toolCalls) {
			let resultText: string;
			let isError = false;
			let targetTool: AgentTool<any> | undefined;
			let denialReason: string | undefined;

			if (toolCall.name === options.memoryTool.name) {
				targetTool = options.memoryTool;
			} else if (options.skillManageTool && toolCall.name === options.skillManageTool.name) {
				targetTool = options.skillManageTool;
			} else if (options.readTool && toolCall.name === options.readTool.name) {
				if (isAllowedReviewReadPath(toolCall.arguments?.path)) {
					targetTool = options.readTool;
				} else {
					denialReason = `Background review only allows \`read\` on AGENTS.md or skills under ${skillsRoot}.`;
				}
			} else if (options.writeTool && toolCall.name === options.writeTool.name) {
				if (isAllowedReviewWritePath(toolCall.arguments?.path)) {
					targetTool = options.writeTool;
				} else {
					denialReason = `Background review only allows \`write\` on ${agentsMdTarget}.`;
				}
			} else if (options.editTool && toolCall.name === options.editTool.name) {
				if (isAllowedReviewWritePath(toolCall.arguments?.path)) {
					targetTool = options.editTool;
				} else {
					denialReason = `Background review only allows \`edit\` on ${agentsMdTarget}.`;
				}
			}

			if (!targetTool) {
				isError = true;
				const allowed = [
					`"${options.memoryTool.name}"`,
					...(options.skillManageTool ? [`"${options.skillManageTool.name}"`] : []),
					...(allowAgentsMd ? ['"read"', '"write"', '"edit" (AGENTS.md only)'] : []),
				].join(", ");
				resultText =
					denialReason ??
					`Background review denied non-whitelisted tool "${toolCall.name}". Only ${allowed} allowed here.`;
			} else {
				try {
					const toolResult = await targetTool.execute(toolCall.id, toolCall.arguments, options.signal);
					const text = toolResult.content
						.filter((c) => c.type === "text")
						.map((c) => c.text)
						.join("\n");
					resultText = text || "ok";
					isError = Boolean((toolResult as { isError?: boolean }).isError);
					if (!isError) {
						const details = toolResult.details as { summary?: string } | undefined;
						if (details?.summary) {
							changes.push(details.summary);
						} else if (resultText) {
							changes.push(resultText);
						}
					}
				} catch (error) {
					isError = true;
					resultText = `Error: ${error instanceof Error ? error.message : String(error)}`;
				}
			}

			const toolResultMessage: ToolResultMessage = {
				role: "toolResult",
				toolCallId: toolCall.id,
				toolName: toolCall.name,
				content: [{ type: "text", text: resultText }],
				isError,
				timestamp: Date.now(),
			};
			workingMessages.push(toolResultMessage);
		}
	}

	return {
		saved: changes.length > 0,
		changes,
		responseText: lastResponseText,
		aborted: false,
		usage,
	};
}
