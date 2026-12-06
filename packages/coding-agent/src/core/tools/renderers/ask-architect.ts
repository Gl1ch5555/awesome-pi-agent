import { Text } from "@earendil-works/pi-tui";
import type { Theme } from "../../../modes/interactive/theme/theme.ts";
import type { ToolDefinition } from "../../extensions/types.ts";
import type { AskArchitectToolDetails } from "../ask-architect.ts";

export const askArchitectRenderers: Pick<
	ToolDefinition<any, AskArchitectToolDetails | undefined>,
	"renderCall" | "renderResult"
> = {
	renderCall(rawArgs: unknown, theme: Theme) {
		const args = rawArgs as { question?: unknown } | undefined;
		const q =
			typeof args?.question === "string" && args.question.trim()
				? args.question.trim().replace(/\s+/g, " ").slice(0, 80)
				: "";
		const suffix = q ? ` ${theme.fg("muted", q)}` : "";
		return new Text(`${theme.fg("toolTitle", theme.bold("ask_architect"))}${suffix}`, 0, 0);
	},
	renderResult(result, { expanded }, theme, context) {
		if (context.isError) {
			const err = result.content
				.filter((c) => c.type === "text")
				.map((c) => c.text || "")
				.join("\n");
			return new Text(err ? `\n${theme.fg("error", err)}` : "", 0, 0);
		}
		const details = result.details as AskArchitectToolDetails | undefined;
		const badge = details?.modelId ? theme.fg("accent", `[${details.modelId}]`) : theme.fg("muted", "Architect");
		if (!expanded) {
			const preview = details?.answerPreview ? ` ${theme.fg("muted", details.answerPreview)}` : "";
			return new Text(`\n${badge}${preview}`, 0, 0);
		}
		const fullText = result.content
			.filter((c) => c.type === "text")
			.map((c) => c.text || "")
			.join("\n");
		return new Text(`\n${badge}\n${theme.fg("toolOutput", fullText)}`, 0, 0);
	},
};
