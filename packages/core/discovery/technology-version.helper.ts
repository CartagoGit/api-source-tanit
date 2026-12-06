import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { ensureInside } from "../helpers/path-containment.helper.js";
import { isRecord, parseJson, readArray, readObject, readString } from "../helpers/parse-json.helper.js";
import { stripJsonComments, stripTrailingCommas } from "../module-resolution/tsconfig-paths.helper.js";

const NPM_SECTIONS = ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"] as const;
const COMPOSER_SECTIONS = ["require", "require-dev"] as const;
const MAX_METADATA_BYTES = 16 * 1024 * 1024;

interface ITechnologyMetadata {
  readonly value?: unknown;
}

/** A missing file permits workspace inheritance; unusable metadata does not. */
export async function readTechnologyMetadata(root: string, file: string): Promise<ITechnologyMetadata | undefined> {
  try {
    const inside = await ensureInside(root, join(root, file));
    if (!inside.ok) return {};
    const info = await stat(inside.resolved);
    if (!info.isFile() || info.size > MAX_METADATA_BYTES) return {};
    const raw = await readFile(inside.resolved, "utf8");
    const parsed = parseJson(file.endsWith("bun.lock") ? stripTrailingCommas(stripJsonComments(raw)) : raw);
    return parsed.ok ? { value: parsed.value } : {};
  } catch (error) {
    return isRecord(error) && error["code"] === "ENOENT" ? undefined : {};
  }
}

/** Keep independent manifest declarations so contradictory values are visible. */
export function dependencyDeclarations(manifest: unknown, name: string, ecosystem: "npm" | "composer"): string[] {
  const sections = ecosystem === "npm" ? NPM_SECTIONS : COMPOSER_SECTIONS;
  return [...new Set(sections.flatMap((section) => {
    const version = readString(readObject(manifest, section), name);
    return version === undefined ? [] : [version];
  }))];
}

/** Opaque dependency sources may contain credentials or local paths. */
export function publicVersionConstraint(value: string): string | undefined {
  const candidate = value.trim();
  return candidate.length <= 160 &&
    /^(?:[\d*vVxX~^<>=!]|dev-)[\da-zA-Z*~^<>=!., |+\-@]*$/u.test(candidate)
    ? candidate
    : undefined;
}

function exactVersion(value: string | undefined): string | undefined {
  return value && /^v?\d+(?:\.\d+){1,3}(?:-[0-9a-z.-]+)?(?:\+[0-9a-z.-]+)?$/iu.test(value)
    ? value
    : undefined;
}

function declaresLockedDependency(importer: unknown, dependency: string, declared: readonly string[]): boolean {
  return dependencyDeclarations(importer, dependency, "npm").some((constraint) => declared.includes(constraint));
}

/** Resolve an npm dependency only when the lock contains this workspace's declaration. */
export function npmLockedVersion(
  lock: unknown,
  workspace: string,
  dependency: string,
  declared: readonly string[],
): string | undefined {
  if (isRecord(lock) && lock["lockfileVersion"] === 1) {
    // npm v1 records one root tree and carries no workspace importer entries.
    const entry = readObject(readObject(lock, "dependencies"), dependency);
    return workspace === "" && declared.length > 0 ? exactVersion(readString(entry, "version")) : undefined;
  }
  const packages = readObject(lock, "packages");
  const importer = readObject(packages, workspace);
  if (!declaresLockedDependency(importer, dependency, declared)) return undefined;
  const segments = workspace === "" ? [] : workspace.split("/");
  for (let count = segments.length; count >= 0; count--) {
    const key = [...segments.slice(0, count), "node_modules", dependency].join("/");
    const entry = readObject(packages, key);
    if (!entry) continue;
    const actualName = readString(entry, "name");
    if (entry["link"] === true || (actualName !== undefined && actualName !== dependency)) return undefined;
    return exactVersion(readString(entry, "version"));
  }
  return undefined;
}

/** Locate the local or hoisted Bun resolution for a proven lock workspace. */
export function bunLockedVersion(
  lock: unknown,
  workspace: string,
  dependency: string,
  declared: readonly string[],
): string | undefined {
  const importer = readObject(readObject(lock, "workspaces"), workspace);
  if (!declaresLockedDependency(importer, dependency, declared)) return undefined;
  const workspaceName = readString(importer, "name");
  const packages = readObject(lock, "packages");
  const entry = (workspace === "" || !workspaceName ? undefined : readArray(packages, `${workspaceName}/${dependency}`))
    ?? readArray(packages, dependency);
  const identity = entry?.[0];
  const prefix = `${dependency}@`;
  return typeof identity === "string" && identity.startsWith(prefix)
    ? exactVersion(identity.slice(prefix.length))
    : undefined;
}

/** Composer resolves one dependency graph for the manifest beside its lockfile. */
export function composerLockedVersions(lock: unknown, dependency: string): string[] {
  const versions = new Set<string>();
  for (const section of ["packages", "packages-dev"]) {
    for (const entry of readArray(lock, section) ?? []) {
      if (!isRecord(entry) || entry["name"] !== dependency) continue;
      const version = exactVersion(readString(entry, "version"));
      if (version) versions.add(version);
    }
  }
  return [...versions];
}
