/**
 * Workspace packages (proposal `r00020` S1).
 *
 * A monorepo resolves a bare specifier to a **workspace** package
 * before it ever looks at `node_modules`: `import { orders } from
 * "@acme/orders"` has to land on `packages/orders/src/index.ts`, not
 * on a copy of that package that a registry happens to hold.
 *
 * Four package managers declare their workspaces, and three of them
 * use the same place:
 *
 *   - npm, yarn (classic and berry) and bun — the `workspaces` field
 *     of the root `package.json`, either as an array or as
 *     `{ packages: [...] }`.
 *   - pnpm — `pnpm-workspace.yaml`, with a `packages:` list.
 *
 * The patterns are globs (`packages/*`), so the resolver has to
 * expand them and read the `package.json` of every directory it
 * finds, to learn the **name** each workspace answers to. The name is
 * the thing the import uses; the directory is only where it lives.
 *
 * The filesystem access is injected: the resolver that owns this
 * service caches the manifests, and a test can pass a fake tree.
 *
 * ## One reader, one glob engine
 *
 * The `packages:` list of a `pnpm-workspace.yaml` is read by
 * [`pnpm-workspace.helper.ts`](../helpers/pnpm-workspace.helper.ts) and the
 * globs are matched by
 * [`workspace-glob.helper.ts`](../helpers/workspace-glob.helper.ts). This
 * service used to carry its own reader and its own glob engine, and the two
 * disagreed: a pattern one of them read and the other did not was a
 * workspace the resolver did not know about.
 */
import { isRecord, parseJson } from "../helpers/parse-json.helper.js";
import { readPnpmWorkspacePatterns } from "../helpers/pnpm-workspace.helper.js";
import {
  matchesWorkspaceGlob,
  splitWorkspaceGlobs,
  workspaceGlobDepth,
  workspaceGlobPrefix,
} from "../helpers/workspace-glob.helper.js";
import { normalizeRelativePath } from "./platform-paths.helper.js";
import type { IWorkspacePackage } from "../../contracts/interfaces/core/module-resolution.interface.js";

/** The filesystem facts this service needs. */
interface IWorkspaceFileSystem {
  /** Reads a text file, or `null` when it does not exist. */
  readonly readTextFile: (absPath: string) => string | null;
  /** The names of the directories inside a directory. */
  readonly listDirectories: (absPath: string) => ReadonlyArray<string>;
}

/** The `workspaces` field of a `package.json`, in both of its shapes. */
function readNpmWorkspacePatterns(manifest: unknown): string[] {
  if (!isRecord(manifest)) return [];
  const workspaces = manifest["workspaces"];
  if (Array.isArray(workspaces)) {
    return workspaces.filter(
      (entry): entry is string => typeof entry === "string",
    );
  }
  if (isRecord(workspaces)) {
    const packages = workspaces["packages"];
    if (Array.isArray(packages)) {
      return packages.filter(
        (entry): entry is string => typeof entry === "string",
      );
    }
  }
  return [];
}

/** The names of the directories inside a directory, relative to the root. */
function listNames(
  projectRoot: string,
  relDir: string,
  fs: IWorkspaceFileSystem,
): ReadonlyArray<string> {
  return fs.listDirectories(relDir === "" ? projectRoot : `${projectRoot}/${relDir}`);
}

/**
 * The directories a literal prefix names, relative to the root.
 *
 * A prefix that does not exist names nothing: the empty list.
 */
function resolvePrefix(
  projectRoot: string,
  prefix: string,
  fs: IWorkspaceFileSystem,
): string[] {
  let current = [""];
  for (const segment of prefix.split("/").filter((s) => s.length > 0)) {
    const next: string[] = [];
    for (const dir of current) {
      if (!listNames(projectRoot, dir, fs).includes(segment)) continue;
      next.push(dir === "" ? segment : `${dir}/${segment}`);
    }
    current = next;
  }
  return current;
}

/** The directories `depth` levels below the roots, relative to the root. */
function enumerateLevels(
  projectRoot: string,
  roots: ReadonlyArray<string>,
  depth: number,
  fs: IWorkspaceFileSystem,
): string[] {
  let current = roots;
  const out: string[] = [];
  for (let level = 0; level < depth; level++) {
    const next: string[] = [];
    for (const dir of current) {
      for (const name of listNames(projectRoot, dir, fs)) {
        const child = dir === "" ? name : `${dir}/${name}`;
        next.push(child);
        out.push(child);
      }
    }
    if (next.length === 0) break;
    current = next;
  }
  return out;
}

/** Every directory below the roots, relative to the root. */
function enumerateRecursive(
  projectRoot: string,
  roots: ReadonlyArray<string>,
  fs: IWorkspaceFileSystem,
): string[] {
  const out: string[] = [];
  const stack = [...roots];
  while (stack.length > 0) {
    const dir = stack.pop()!;
    for (const name of listNames(projectRoot, dir, fs)) {
      const child = dir === "" ? name : `${dir}/${name}`;
      out.push(child);
      stack.push(child);
    }
  }
  return out;
}

/**
 * Expand a workspace pattern into the directories it covers.
 *
 * The walk is this service's — the file system is injected — but what a
 * pattern *means* is the shared engine's: the candidates this walk finds
 * are filtered with it, so this service and the workspace materializer
 * answer the same question the same way.
 */
function expandPattern(
  projectRoot: string,
  pattern: string,
  fs: IWorkspaceFileSystem,
): string[] {
  const roots = resolvePrefix(projectRoot, workspaceGlobPrefix(pattern), fs);
  if (roots.length === 0) return [];
  const depth = workspaceGlobDepth(pattern);
  const candidates =
    depth === 0
      ? roots
      : depth === Number.POSITIVE_INFINITY
        ? enumerateRecursive(projectRoot, roots, fs)
        : enumerateLevels(projectRoot, roots, depth, fs);
  return candidates.filter((rel) => matchesWorkspaceGlob(pattern, rel));
}

/**
 * The workspace packages of a project.
 *
 * The root project itself is **not** included: it is not a workspace
 * member, it is the project. A package that imports itself by name
 * is a mistake, not a resolution.
 *
 * @param projectRoot Absolute path of the project root.
 * @param fs          The filesystem facts to read with.
 */
export function detectWorkspacePackages(
  projectRoot: string,
  fs: {
    readonly readTextFile: (absPath: string) => string | null;
    readonly listDirectories: (absPath: string) => ReadonlyArray<string>;
  },
): ReadonlyArray<IWorkspacePackage> {
  const root = projectRoot.replace(/[/\\]+$/, "");
  const patterns: string[] = [];

  const rootManifest = fs.readTextFile(`${root}/package.json`);
  if (rootManifest !== null) {
    const parsed = parseJson(rootManifest);
    if (parsed.ok) patterns.push(...readNpmWorkspacePatterns(parsed.value));
  }

  const pnpmWorkspace = fs.readTextFile(`${root}/pnpm-workspace.yaml`);
  if (pnpmWorkspace !== null) {
    patterns.push(...readPnpmWorkspacePatterns(pnpmWorkspace));
  }

  const { include, exclude } = splitWorkspaceGlobs(patterns);

  const included = new Set<string>();
  const excluded = new Set<string>();
  for (const raw of include) {
    const pattern = normalizeRelativePath(raw);
    if (!pattern) continue;
    for (const rel of expandPattern(root, pattern, fs)) included.add(rel);
  }
  for (const raw of exclude) {
    const pattern = normalizeRelativePath(raw);
    if (!pattern) continue;
    for (const rel of expandPattern(root, pattern, fs)) excluded.add(rel);
  }

  const out: IWorkspacePackage[] = [];
  for (const rel of included) {
    if (excluded.has(rel)) continue;
    const dir = `${root}/${rel}`;
    const manifestText = fs.readTextFile(`${dir}/package.json`);
    if (manifestText === null) continue;
    const parsed = parseJson(manifestText);
    if (!parsed.ok || !isRecord(parsed.value)) continue;
    const name = parsed.value["name"];
    if (typeof name !== "string" || name.length === 0) continue;
    out.push({
      name,
      dir,
      relativeDir: rel,
    });
  }
  return out;
}
