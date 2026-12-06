export {
	type AskArchitectToolDetails,
	type AskArchitectToolOptions,
	createAskArchitectToolDefinition,
} from "./ask-architect.ts";
export {
	type BashOperations,
	type BashSpawnContext,
	type BashSpawnHook,
	type BashToolDetails,
	type BashToolInput,
	type BashToolOptions,
	createBashTool,
	createBashToolDefinition,
	createLocalBashOperations,
} from "./bash.ts";
export {
	createEditTool,
	createEditToolDefinition,
	type EditOperations,
	type EditToolDetails,
	type EditToolInput,
	type EditToolOptions,
} from "./edit.ts";
export { withFileMutationQueue } from "./file-mutation-queue.ts";
export {
	createFindTool,
	createFindToolDefinition,
	type FindOperations,
	type FindToolDetails,
	type FindToolInput,
	type FindToolOptions,
} from "./find.ts";
export {
	createGrepTool,
	createGrepToolDefinition,
	type GrepOperations,
	type GrepToolDetails,
	type GrepToolInput,
	type GrepToolOptions,
} from "./grep.ts";
export {
	createLsTool,
	createLsToolDefinition,
	type LsOperations,
	type LsToolDetails,
	type LsToolInput,
	type LsToolOptions,
} from "./ls.ts";
export {
	createLocalPowerShellOperations,
	createPowerShellTool,
	createPowerShellToolDefinition,
	type PowerShellOperations,
	type PowerShellSpawnContext,
	type PowerShellSpawnHook,
	type PowerShellToolDetails,
	type PowerShellToolInput,
	type PowerShellToolOptions,
} from "./powershell.ts";
export {
	createReadTool,
	createReadToolDefinition,
	type ReadOperations,
	type ReadToolDetails,
	type ReadToolInput,
	type ReadToolOptions,
} from "./read.ts";
export {
	DEFAULT_MAX_BYTES,
	DEFAULT_MAX_LINES,
	formatSize,
	type TruncationOptions,
	type TruncationResult,
	truncateHead,
	truncateLine,
	truncateTail,
} from "./truncate.ts";
export {
	createAskQuestionsToolDefinition,
	formatCompactAnswers,
	MAX_ASK_QUESTIONS,
	normalizeAskQuestionsRequest,
	type AskQuestionAnswer,
	type AskQuestionItem,
	type AskQuestionsHandler,
	type AskQuestionsRequest,
	type AskQuestionsResponse,
	type AskQuestionsToolDetails,
	type AskQuestionsToolOptions,
} from "./ask-questions.ts";
export {
	createMemoryToolDefinition,
	type MemoryToolDetails,
	type MemoryToolOptions,
} from "./memory.ts";
export {
	createSkillManageToolDefinition,
	type SkillManageToolDetails,
	type SkillManageToolOptions,
} from "./skill-manage.ts";
export {
	createWebFetchToolDefinition,
	type WebFetchToolDetails,
	type WebFetchToolOptions,
} from "./web-fetch.ts";
export {
	createWebSearchToolDefinition,
	resolveSearchApiKey,
	SEARCH_PROVIDERS,
	type SearchProviderMeta,
	type SearchResultItem,
	type WebSearchInput,
	type WebSearchToolDetails,
	type WebSearchToolOptions,
} from "./web-search.ts";
export {
	createWriteTool,
	createWriteToolDefinition,
	type WriteOperations,
	type WriteToolInput,
	type WriteToolOptions,
} from "./write.ts";

import type { AgentTool } from "@earendil-works/pi-agent-core";
import type { ToolDefinition } from "../extensions/types.ts";
import { type BashToolOptions, createBashTool, createBashToolDefinition } from "./bash.ts";
import { createEditTool, createEditToolDefinition, type EditToolOptions } from "./edit.ts";
import { createFindTool, createFindToolDefinition, type FindToolOptions } from "./find.ts";
import { createGrepTool, createGrepToolDefinition, type GrepToolOptions } from "./grep.ts";
import { createLsTool, createLsToolDefinition, type LsToolOptions } from "./ls.ts";
import { type AskArchitectToolOptions, createAskArchitectToolDefinition } from "./ask-architect.ts";
import { type AskQuestionsToolOptions, createAskQuestionsToolDefinition } from "./ask-questions.ts";
import { createMemoryToolDefinition, type MemoryToolOptions } from "./memory.ts";
import { createSkillManageToolDefinition, type SkillManageToolOptions } from "./skill-manage.ts";
import { createPowerShellTool, createPowerShellToolDefinition, type PowerShellToolOptions } from "./powershell.ts";
import { createReadTool, createReadToolDefinition, type ReadToolOptions } from "./read.ts";
import { wrapToolDefinition } from "./tool-definition-wrapper.ts";
import { createWebFetchToolDefinition, type WebFetchToolOptions } from "./web-fetch.ts";
import { createWebSearchToolDefinition, type WebSearchToolOptions } from "./web-search.ts";
import { createWriteTool, createWriteToolDefinition, type WriteToolOptions } from "./write.ts";

export type Tool = AgentTool<any>;
export type ToolDef = ToolDefinition<any, any>;
export type ToolName =
	| "read"
	| "bash"
	| "powershell"
	| "edit"
	| "write"
	| "grep"
	| "find"
	| "ls"
	| "memory"
	| "skill_manage"
	| "web_search"
	| "web_fetch"
	| "ask_questions"
	| "ask_architect";
export const allToolNames: Set<ToolName> = new Set([
	"read",
	"bash",
	"powershell",
	"edit",
	"write",
	"grep",
	"find",
	"ls",
	"memory",
	"skill_manage",
	"web_search",
	"web_fetch",
	"ask_questions",
	"ask_architect",
]);

export interface ToolsOptions {
	read?: ReadToolOptions;
	bash?: BashToolOptions;
	powershell?: PowerShellToolOptions;
	write?: WriteToolOptions;
	edit?: EditToolOptions;
	grep?: GrepToolOptions;
	find?: FindToolOptions;
	ls?: LsToolOptions;
	memory?: MemoryToolOptions;
	skillManage?: SkillManageToolOptions;
	webSearch?: WebSearchToolOptions;
	webFetch?: WebFetchToolOptions;
	askQuestions?: AskQuestionsToolOptions;
	askArchitect?: AskArchitectToolOptions;
}

export function createToolDefinition(toolName: ToolName, cwd: string, options?: ToolsOptions): ToolDef {
	switch (toolName) {
		case "read":
			return createReadToolDefinition(cwd, options?.read);
		case "bash":
			return createBashToolDefinition(cwd, options?.bash);
		case "powershell":
			return createPowerShellToolDefinition(cwd, options?.powershell);
		case "edit":
			return createEditToolDefinition(cwd, options?.edit);
		case "write":
			return createWriteToolDefinition(cwd, options?.write);
		case "grep":
			return createGrepToolDefinition(cwd, options?.grep);
		case "find":
			return createFindToolDefinition(cwd, options?.find);
		case "ls":
			return createLsToolDefinition(cwd, options?.ls);
		case "memory":
			return createMemoryToolDefinition(cwd, options?.memory);
		case "skill_manage":
			return createSkillManageToolDefinition(options?.skillManage);
		case "web_search":
			return createWebSearchToolDefinition(options?.webSearch);
		case "web_fetch":
			return createWebFetchToolDefinition(options?.webFetch);
		case "ask_questions":
			return createAskQuestionsToolDefinition(options?.askQuestions);
		case "ask_architect":
			return createAskArchitectToolDefinition(options?.askArchitect);
		default:
			throw new Error(`Unknown tool name: ${toolName}`);
	}
}

export function createTool(toolName: ToolName, cwd: string, options?: ToolsOptions): Tool {
	switch (toolName) {
		case "read":
			return createReadTool(cwd, options?.read);
		case "bash":
			return createBashTool(cwd, options?.bash);
		case "powershell":
			return createPowerShellTool(cwd, options?.powershell);
		case "edit":
			return createEditTool(cwd, options?.edit);
		case "write":
			return createWriteTool(cwd, options?.write);
		case "grep":
			return createGrepTool(cwd, options?.grep);
		case "find":
			return createFindTool(cwd, options?.find);
		case "ls":
			return createLsTool(cwd, options?.ls);
		case "memory":
			return wrapToolDefinition(createMemoryToolDefinition(cwd, options?.memory));
		case "skill_manage":
			return wrapToolDefinition(createSkillManageToolDefinition(options?.skillManage));
		case "web_search":
			return wrapToolDefinition(createWebSearchToolDefinition(options?.webSearch));
		case "web_fetch":
			return wrapToolDefinition(createWebFetchToolDefinition(options?.webFetch));
		case "ask_questions":
			return wrapToolDefinition(createAskQuestionsToolDefinition(options?.askQuestions));
		case "ask_architect":
			return wrapToolDefinition(createAskArchitectToolDefinition(options?.askArchitect));
		default:
			throw new Error(`Unknown tool name: ${toolName}`);
	}
}

export function createCodingToolDefinitions(cwd: string, options?: ToolsOptions): ToolDef[] {
	return [
		createReadToolDefinition(cwd, options?.read),
		createBashToolDefinition(cwd, options?.bash),
		createEditToolDefinition(cwd, options?.edit),
		createWriteToolDefinition(cwd, options?.write),
	];
}

export function createReadOnlyToolDefinitions(cwd: string, options?: ToolsOptions): ToolDef[] {
	return [
		createReadToolDefinition(cwd, options?.read),
		createGrepToolDefinition(cwd, options?.grep),
		createFindToolDefinition(cwd, options?.find),
		createLsToolDefinition(cwd, options?.ls),
	];
}

export function createAllToolDefinitions(cwd: string, options?: ToolsOptions): Record<ToolName, ToolDef> {
	return {
		read: createReadToolDefinition(cwd, options?.read),
		bash: createBashToolDefinition(cwd, options?.bash),
		powershell: createPowerShellToolDefinition(cwd, options?.powershell),
		edit: createEditToolDefinition(cwd, options?.edit),
		write: createWriteToolDefinition(cwd, options?.write),
		grep: createGrepToolDefinition(cwd, options?.grep),
		find: createFindToolDefinition(cwd, options?.find),
		ls: createLsToolDefinition(cwd, options?.ls),
		memory: createMemoryToolDefinition(cwd, options?.memory),
		skill_manage: createSkillManageToolDefinition(options?.skillManage),
		web_search: createWebSearchToolDefinition(options?.webSearch),
		web_fetch: createWebFetchToolDefinition(options?.webFetch),
		ask_questions: createAskQuestionsToolDefinition(options?.askQuestions),
		ask_architect: createAskArchitectToolDefinition(options?.askArchitect),
	};
}

export function createCodingTools(cwd: string, options?: ToolsOptions): Tool[] {
	return [
		createReadTool(cwd, options?.read),
		createBashTool(cwd, options?.bash),
		createEditTool(cwd, options?.edit),
		createWriteTool(cwd, options?.write),
	];
}

export function createReadOnlyTools(cwd: string, options?: ToolsOptions): Tool[] {
	return [
		createReadTool(cwd, options?.read),
		createGrepTool(cwd, options?.grep),
		createFindTool(cwd, options?.find),
		createLsTool(cwd, options?.ls),
	];
}

export function createAllTools(cwd: string, options?: ToolsOptions): Record<ToolName, Tool> {
	return {
		read: createReadTool(cwd, options?.read),
		bash: createBashTool(cwd, options?.bash),
		powershell: createPowerShellTool(cwd, options?.powershell),
		edit: createEditTool(cwd, options?.edit),
		write: createWriteTool(cwd, options?.write),
		grep: createGrepTool(cwd, options?.grep),
		find: createFindTool(cwd, options?.find),
		ls: createLsTool(cwd, options?.ls),
		memory: wrapToolDefinition(createMemoryToolDefinition(cwd, options?.memory)),
		skill_manage: wrapToolDefinition(createSkillManageToolDefinition(options?.skillManage)),
		web_search: wrapToolDefinition(createWebSearchToolDefinition(options?.webSearch)),
		web_fetch: wrapToolDefinition(createWebFetchToolDefinition(options?.webFetch)),
		ask_questions: wrapToolDefinition(createAskQuestionsToolDefinition(options?.askQuestions)),
		ask_architect: wrapToolDefinition(createAskArchitectToolDefinition(options?.askArchitect)),
	};
}
