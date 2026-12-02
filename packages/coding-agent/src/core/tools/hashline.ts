import { applyEditsToNormalizedContent, type Edit, type TextReplacement } from "./edit-diff.ts";

const HASHLINE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export interface HashlineEdit {
	oldText?: string;
	anchor?: string;
	endAnchor?: string;
	newText: string;
}

/**
 * Deterministic 2-character hash of a single line (without trailing CR).
 * Uses 32-char Crockford-like alphabet without ambiguous 0/O/1/I.
 */
export function computeLineHash(line: string): string {
	const clean = line.replace(/\r?\n?$/, "");
	let hash = 0x811c9dc5;
	for (let i = 0; i < clean.length; i++) {
		hash ^= clean.charCodeAt(i);
		hash = Math.imul(hash, 0x01000193) >>> 0;
	}
	const c1 = HASHLINE_ALPHABET[(hash >>> 5) & 31]!;
	const c2 = HASHLINE_ALPHABET[hash & 31]!;
	return `${c1}${c2}`;
}

export function formatLinesWithHash(content: string, startLine = 1): string {
	const lines = content.split("\n");
	return lines.map((line, idx) => `${startLine + idx}#${computeLineHash(line)}: ${line}`).join("\n");
}

export function parseHashlineAnchor(raw: string): { line: number; hash: string } | undefined {
	const match = raw.trim().match(/^(\d+)#([A-Za-z0-9]{2})$/);
	if (!match) return undefined;
	const line = Number(match[1]);
	if (!Number.isSafeInteger(line) || line < 1) return undefined;
	return { line, hash: match[2]!.toUpperCase() };
}

function parseAnchorRangeFromOldText(
	raw: string,
): { start: { line: number; hash: string }; end?: { line: number; hash: string } } | undefined {
	const trimmed = raw.trim();
	const rangeMatch = trimmed.match(/^(\d+#[A-Za-z0-9]{2})\s*(?:\.\.|-)\s*(\d+#[A-Za-z0-9]{2})$/);
	if (rangeMatch) {
		const start = parseHashlineAnchor(rangeMatch[1]!);
		const end = parseHashlineAnchor(rangeMatch[2]!);
		if (start && end) return { start, end };
	}
	const single = parseHashlineAnchor(trimmed);
	if (single) return { start: single };
	return undefined;
}

function findUniqueNearbyHashInRadius(
	lines: ReadonlyArray<string>,
	targetLine1Based: number,
	expectedHash: string,
	radius: number,
): number | undefined {
	const minLine = Math.max(1, targetLine1Based - radius);
	const maxLine = Math.min(lines.length, targetLine1Based + radius);
	let matchedLine: number | undefined;
	for (let lineNum = minLine; lineNum <= maxLine; lineNum++) {
		const text = lines[lineNum - 1]!;
		if (text.trim().length < 6) continue;
		if (computeLineHash(text) === expectedHash) {
			if (matchedLine !== undefined) return undefined;
			matchedLine = lineNum;
		}
	}
	return matchedLine;
}

function findUniqueNearbyHash(
	lines: ReadonlyArray<string>,
	targetLine1Based: number,
	expectedHash: string,
	radius = 25,
): number | undefined {
	const tight = findUniqueNearbyHashInRadius(lines, targetLine1Based, expectedHash, Math.min(8, radius));
	if (tight !== undefined) return tight;
	return findUniqueNearbyHashInRadius(lines, targetLine1Based, expectedHash, radius);
}

function formatNearbyHashlines(lines: ReadonlyArray<string>, centerLine1Based: number, radius = 2): string {
	const start = Math.max(1, centerLine1Based - radius);
	const end = Math.min(lines.length, centerLine1Based + radius);
	const out: string[] = [];
	for (let l = start; l <= end; l++) {
		const text = lines[l - 1]!;
		out.push(`  ${l}#${computeLineHash(text)}: ${text}`);
	}
	return out.join("\n");
}

export function applyHashlineOrExactEdits(
	normalizedContent: string,
	edits: ReadonlyArray<HashlineEdit>,
	path: string,
): { baseContent: string; newContent: string; replacements: TextReplacement[] } {
	const hasAnyAnchor = edits.some(
		(e) => typeof e.anchor === "string" || (typeof e.oldText === "string" && parseAnchorRangeFromOldText(e.oldText) !== undefined),
	);
	if (!hasAnyAnchor) {
		const exactEdits: Edit[] = edits.map((e) => ({
			oldText: e.oldText ?? "",
			newText: e.newText,
		}));
		return applyEditsToNormalizedContent(normalizedContent, exactEdits, path);
	}

	const lines = normalizedContent.split("\n");
	const lineStarts: number[] = new Array(lines.length);
	let offset = 0;
	for (let i = 0; i < lines.length; i++) {
		lineStarts[i] = offset;
		offset += lines[i]!.length + 1; // +1 for '\n'
	}

	const replacements: TextReplacement[] = [];

	for (let idx = 0; idx < edits.length; idx++) {
		const edit = edits[idx]!;
		let startRef = edit.anchor ? parseHashlineAnchor(edit.anchor) : undefined;
		let endRef = edit.endAnchor ? parseHashlineAnchor(edit.endAnchor) : undefined;

		if (!startRef && typeof edit.oldText === "string") {
			const parsed = parseAnchorRangeFromOldText(edit.oldText);
			if (parsed) {
				startRef = parsed.start;
				endRef = parsed.end ?? endRef;
			}
		}

		if (startRef) {
			if (startRef.line > lines.length) {
				throw new Error(
					`Hashline anchor ${startRef.line}#${startRef.hash} is out of bounds in ${path} (${lines.length} lines).`,
				);
			}
			const startLineText = lines[startRef.line - 1]!;
			const actualStartHash = computeLineHash(startLineText);
			if (actualStartHash !== startRef.hash) {
				// If exact oldText was also provided alongside a stale anchor, try exact match first.
				if (typeof edit.oldText === "string" && edit.oldText.length > 0 && !parseAnchorRangeFromOldText(edit.oldText)) {
					try {
						const single = applyEditsToNormalizedContent(
							normalizedContent,
							[{ oldText: edit.oldText, newText: edit.newText }],
							path,
						);
						replacements.push(...single.replacements);
						continue;
					} catch {
						// Fall through to relocation / mismatch error.
					}
				}

				// If an earlier edit shifted line numbers, relocate when the non-trivial line hash is unique nearby.
				const relocatedStart = findUniqueNearbyHash(lines, startRef.line, startRef.hash);
				const delta = relocatedStart !== undefined ? relocatedStart - startRef.line : 0;
				const relocatedEnd = endRef && relocatedStart !== undefined ? endRef.line + delta : undefined;
				const endMatchesAtDelta =
					!endRef ||
					(relocatedEnd !== undefined &&
						relocatedEnd >= relocatedStart! &&
						relocatedEnd <= lines.length &&
						computeLineHash(lines[relocatedEnd - 1]!) === endRef.hash);

				if (relocatedStart !== undefined && endMatchesAtDelta) {
					startRef = { line: relocatedStart, hash: startRef.hash };
					if (endRef && relocatedEnd !== undefined) {
						endRef = { line: relocatedEnd, hash: endRef.hash };
					}
				} else {
					const nearby = formatNearbyHashlines(lines, startRef.line);
					const hint = relocatedStart !== undefined ? ` Found #${startRef.hash} at line ${relocatedStart}.` : "";
					throw new Error(
						`Hashline mismatch in ${path} at line ${startRef.line}: expected ${startRef.line}#${startRef.hash}, got ${startRef.line}#${actualStartHash} ("${startLineText.trim().slice(0, 60)}").${hint} Re-read and retry.\nNearby lines:\n${nearby}`,
					);
				}
			}
			const endLine = endRef ? endRef.line : startRef.line;
			if (endRef) {
				if (endRef.line < startRef.line || endRef.line > lines.length) {
					throw new Error(
						`Hashline endAnchor ${endRef.line}#${endRef.hash} is invalid in ${path} (start line ${startRef.line}, total ${lines.length}).`,
					);
				}
				const endLineText = lines[endRef.line - 1]!;
				const actualEndHash = computeLineHash(endLineText);
				if (actualEndHash !== endRef.hash) {
					const nearby = formatNearbyHashlines(lines, endRef.line);
					throw new Error(
						`Hashline mismatch in ${path} at line ${endRef.line}: expected ${endRef.line}#${endRef.hash}, got ${endRef.line}#${actualEndHash} ("${endLineText.trim().slice(0, 60)}"). Re-read and retry.\nNearby lines:\n${nearby}`,
					);
				}
			}

			const matchIndex = lineStarts[startRef.line - 1]!;
			const lastLineIdx = endLine - 1;
			const matchEnd = lineStarts[lastLineIdx]! + lines[lastLineIdx]!.length;
			replacements.push({
				matchIndex,
				matchLength: matchEnd - matchIndex,
				newText: edit.newText,
			});
		} else {
			// Exact oldText fallback in mixed edit arrays
			const oldText = edit.oldText ?? "";
			const single = applyEditsToNormalizedContent(normalizedContent, [{ oldText, newText: edit.newText }], path);
			replacements.push(...single.replacements);
		}
	}

	replacements.sort((a, b) => a.matchIndex - b.matchIndex);
	for (let i = 1; i < replacements.length; i++) {
		const prev = replacements[i - 1]!;
		const curr = replacements[i]!;
		if (prev.matchIndex + prev.matchLength > curr.matchIndex) {
			throw new Error(`Overlapping edits in ${path}. Merge nearby changes into a single edit.`);
		}
	}

	const parts: string[] = [];
	let pos = 0;
	for (const r of replacements) {
		parts.push(normalizedContent.slice(pos, r.matchIndex));
		parts.push(r.newText);
		pos = r.matchIndex + r.matchLength;
	}
	parts.push(normalizedContent.slice(pos));

	return {
		baseContent: normalizedContent,
		newContent: parts.join(""),
		replacements,
	};
}
