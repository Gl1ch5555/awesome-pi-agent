import type { AgentMessage, ThinkingLevel } from "@earendil-works/pi-agent-core";
import { getDocsPath, getExamplesPath, getReadmePath } from "../config.ts";

const smallTalk =
	/^(?:hi|hello|hey|thanks|thank you|ok(?:ay)?|yes|no|bye|привет|здравствуйте|спасибо|ок|хорошо|да|нет|пока|👍)[\s!.,?]*$/iu;

export function trivialMessage(text: string): boolean {
	return smallTalk.test(text.trim());
}

export function lighterThinking(messages: AgentMessage[], levels: readonly ThinkingLevel[]): ThinkingLevel | undefined {
	const last = messages.at(-1);
	if (last?.role !== "user") return;
	const content = last.content;
	const text =
		typeof content === "string" ? content : content.length === 1 && content[0].type === "text" ? content[0].text : "";
	if (trivialMessage(text) && levels.includes("minimal")) return "minimal";
	if (
		levels.includes("low") &&
		(trivialMessage(text) || /^(?:translate|summarize|переведи|кратко)\s.{1,180}$/iu.test(text.trim()))
	)
		return "low";
}

/** Stable for a loadout: never classify the latest user text into the cached prefix. */
export function compactDocs(canInspect: boolean): string {
	const docs = `Pi: ${getReadmePath()}; fork identity, features and changelog: ${getDocsPath()}/pi-awesome.md, CHANGELOG.md.`;
	return canInspect
		? `${docs} Before changing pi itself, read relevant docs under ${getDocsPath()} and examples under ${getExamplesPath()} in full, following cross-references.`
		: docs;
}
