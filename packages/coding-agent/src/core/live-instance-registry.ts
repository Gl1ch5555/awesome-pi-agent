import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { getAgentDir } from "../config.ts";
import { normalizePath, pathsEqual, resolvePath } from "../utils/paths.ts";

export interface LiveWebInstanceInfo {
	pid: number;
	url: string;
	host: string;
	port: number;
	sessionFile?: string;
	cwd: string;
	updatedAt: number;
}

function getInstancesDir(agentDir = getAgentDir()): string {
	return join(agentDir, "instances");
}

function getInstanceFilePath(pid: number, agentDir = getAgentDir()): string {
	return join(getInstancesDir(agentDir), `web-${pid}.json`);
}

function isPidAlive(pid: number): boolean {
	if (!Number.isInteger(pid) || pid <= 0) return false;
	try {
		process.kill(pid, 0);
		return true;
	} catch (error) {
		const code = (error as NodeJS.ErrnoException | undefined)?.code;
		return code === "EPERM";
	}
}

export function registerLiveWebInstance(info: LiveWebInstanceInfo, agentDir = getAgentDir()): void {
	try {
		const dir = getInstancesDir(agentDir);
		mkdirSync(dir, { recursive: true });
		writeFileSync(getInstanceFilePath(info.pid, agentDir), JSON.stringify(info, null, 2));
	} catch {
		// Best-effort registry write
	}
}

export function unregisterLiveWebInstance(pid = process.pid, agentDir = getAgentDir()): void {
	try {
		rmSync(getInstanceFilePath(pid, agentDir), { force: true });
	} catch {
		// Ignore cleanup errors
	}
}

export function listLiveWebInstances(agentDir = getAgentDir()): LiveWebInstanceInfo[] {
	const dir = getInstancesDir(agentDir);
	if (!existsSync(dir)) return [];
	const results: LiveWebInstanceInfo[] = [];
	try {
		for (const file of readdirSync(dir)) {
			if (!file.startsWith("web-") || !file.endsWith(".json")) continue;
			const fullPath = join(dir, file);
			try {
				const parsed = JSON.parse(readFileSync(fullPath, "utf-8")) as LiveWebInstanceInfo;
				if (!parsed || typeof parsed.pid !== "number" || typeof parsed.url !== "string") {
					rmSync(fullPath, { force: true });
					continue;
				}
				if (!isPidAlive(parsed.pid)) {
					rmSync(fullPath, { force: true });
					continue;
				}
				results.push(parsed);
			} catch {
				rmSync(fullPath, { force: true });
			}
		}
	} catch {
		return [];
	}
	return results.sort((a, b) => b.updatedAt - a.updatedAt);
}

export function findLiveWebInstanceBySession(
	sessionFile: string | undefined,
	agentDir = getAgentDir(),
): LiveWebInstanceInfo | undefined {
	if (!sessionFile) return undefined;
	const normalizedTarget = normalizePath(sessionFile);
	return listLiveWebInstances(agentDir).find(
		(inst) => inst.pid !== process.pid && inst.sessionFile && pathsEqual(normalizePath(inst.sessionFile), normalizedTarget),
	);
}

function getPinnedProjectsPath(agentDir = getAgentDir()): string {
	return join(agentDir, "projects.json");
}

export function loadPinnedProjects(agentDir = getAgentDir()): string[] {
	const file = getPinnedProjectsPath(agentDir);
	if (!existsSync(file)) return [];
	try {
		const parsed = JSON.parse(readFileSync(file, "utf-8"));
		if (!Array.isArray(parsed)) return [];
		const seen = new Set<string>();
		const out: string[] = [];
		for (const entry of parsed) {
			if (typeof entry !== "string" || !entry.trim()) continue;
			const resolved = resolvePath(entry.trim());
			if (!seen.has(resolved)) {
				seen.add(resolved);
				out.push(resolved);
			}
		}
		return out;
	} catch {
		return [];
	}
}

export function savePinnedProjects(projects: string[], agentDir = getAgentDir()): void {
	try {
		mkdirSync(agentDir, { recursive: true });
		writeFileSync(getPinnedProjectsPath(agentDir), JSON.stringify(projects, null, 2));
	} catch {
		// Ignore write errors
	}
}

export function addPinnedProject(dirPath: string, agentDir = getAgentDir()): string[] {
	const resolved = resolvePath(dirPath);
	const current = loadPinnedProjects(agentDir);
	if (!current.some((p) => pathsEqual(p, resolved))) {
		current.unshift(resolved);
		savePinnedProjects(current, agentDir);
	}
	return current;
}

export function removePinnedProject(dirPath: string, agentDir = getAgentDir()): string[] {
	const resolved = resolvePath(dirPath);
	const next = loadPinnedProjects(agentDir).filter((p) => !pathsEqual(p, resolved));
	savePinnedProjects(next, agentDir);
	return next;
}
