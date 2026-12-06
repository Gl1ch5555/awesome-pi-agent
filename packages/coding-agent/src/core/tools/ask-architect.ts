import { Type } from "typebox";
import type { ToolDefinition } from "../extensions/types.ts";

const askArchitectSchema = Type.Object({
	question: Type.String({
		description: "Clear technical, architectural, or implementation question for the stronger architect model.",
	}),
	context: Type.Optional(
		Type.String({
			description: "Optional relevant code snippet, error, or constraints to help the architect give an exact answer.",
		}),
	),
});

export interface AskArchitectToolDetails {
	modelId?: string;
	answerPreview?: string;
}

export interface AskArchitectToolOptions {
	consult?: (
		req: { question: string; context?: string },
		signal?: AbortSignal,
	) => Promise<{ answer: string; modelId: string }>;
}

export function createAskArchitectToolDefinition(
	options?: AskArchitectToolOptions,
): ToolDefinition<typeof askArchitectSchema, AskArchitectToolDetails> {
	return {
		name: "ask_architect",
		label: "ask_architect",
		description:
			"Ask the configured stronger architect model a direct technical or architectural question (plain text, no tool calls) to get exact guidance, formulas, or design advice.",
		promptSnippet: "Consult the stronger architect model for design, API, formula, or debugging advice",
		promptGuidelines: [
			"Use `ask_architect` when you are uncertain about architecture, engine/API details, math formulas, or hit a tricky bug — the stronger model answers concisely without wasting local context.",
		],
		parameters: askArchitectSchema,
		async execute(_toolCallId, params, signal) {
			const question = typeof params.question === "string" ? params.question.trim() : "";
			if (!question) {
				return {
					content: [{ type: "text", text: "Error: Provide a non-empty question for the architect model." }],
					isError: true,
					details: {},
				};
			}
			if (!options?.consult) {
				return {
					content: [{ type: "text", text: "Error: Architect consultation is not configured in this session." }],
					isError: true,
					details: {},
				};
			}
			try {
				const res = await options.consult(
					{
						question,
						context: typeof params.context === "string" ? params.context : undefined,
					},
					signal,
				);
				const preview = res.answer.split(/\r?\n/).find((l) => l.trim().length > 0)?.slice(0, 120) ?? "";
				return {
					content: [{ type: "text", text: `[Architect: ${res.modelId}]\n${res.answer}` }],
					details: {
						modelId: res.modelId,
						answerPreview: preview,
					},
				};
			} catch (err) {
				return {
					content: [
						{
							type: "text",
							text: `Architect error: ${err instanceof Error ? err.message : String(err)}`,
						},
					],
					isError: true,
					details: {},
				};
			}
		},
	};
}
