export const ECONOMY_DEFAULTS = {
	smartContext: false,
	readCache: true,
	adaptivePrompt: true,
	smartOutput: true,
	antiLoop: true,
	smartThinking: false,
	lazyTools: false,
	smartMemory: true,
	statistics: true,
	autoVerify: false,
	speed: true,
	detailedStats: false,
};

export type EconomySettings = typeof ECONOMY_DEFAULTS;

export const ECONOMY_KEYS = Object.keys(ECONOMY_DEFAULTS) as (keyof EconomySettings)[];

export const ECONOMY_DESCRIPTIONS: Record<keyof EconomySettings, string> = {
	smartContext: "Trim older context to reduce token use.",
	readCache: "Reuse reads of unchanged files.",
	adaptivePrompt: "Adapt prompt instructions to the task.",
	smartOutput: "Condense large tool results.",
	antiLoop: "Detect repeated unproductive actions.",
	smartThinking: "Adapt reasoning effort to the task.",
	lazyTools: "Load tool definitions on demand.",
	smartMemory: "Select relevant memories for the task.",
	statistics: "Enable usage statistics via /usage. Inline displays are independent.",
	autoVerify: "Automatically verify changes.",
	speed: "Show generation speed inline.",
	detailedStats: "Show detailed usage statistics inline.",
};
