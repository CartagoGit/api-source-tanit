import { readSourceText } from "../helpers/read-bounded-text.helper.js";
import {
  CLIENT_HTTP_MECHANISMS,
  PROJECT_TECHNOLOGIES,
  type ClientHttpMechanism,
  type ProjectTechnologyInventory,
} from "../../contracts/constants/core/project-technology.constant.js";
import type { IIndexedFile } from "../../contracts/interfaces/core/index.interface.js";
import { readArray, readObject, readString } from "../helpers/parse-json.helper.js";
import { isAstCapable } from "../index/ast-cache.service.js";
import { joinPosix } from "../index/file-cache.service.js";
import { ProjectIndex } from "../index/project-index.service.js";
import { parseWithProgram } from "../language-frontends/typescript/typescript.parser.js";
import { scanClientConsumption } from "./client-consumption.service.js";
import {
  bunLockedVersion,
  composerLockedVersions,
  dependencyDeclarations,
  npmLockedVersion,
  publicVersionConstraint,
  readTechnologyMetadata,
} from "./technology-version.helper.js";

type Technology = ProjectTechnologyInventory[number]["technologies"][number];
type TechnologyId = Technology["id"];
type Evidence = Technology["evidence"][number];
type ObservedHttp = ProjectTechnologyInventory[number]["observedHttp"][number];
type TechnologyMetadata = Awaited<ReturnType<typeof readTechnologyMetadata>>;

const NPM_TECHNOLOGIES = new Map<string, TechnologyId>([
  ["@angular/core", "angular"],
  ["@nestjs/core", "nestjs"],
  ["angular", "angularjs"],
  ["astro", "astro"],
  ["axios", "axios"],
  ["express", "express"],
  ["fastify", "fastify"],
  ["jquery", "jquery"],
  ["react", "react"],
  ["solid-js", "solid"],
  ["svelte", "svelte"],
  ["typescript", "typescript"],
  ["vue", "vue"],
]);
const COMPOSER_TECHNOLOGIES = new Map<string, TechnologyId>([
  ["laravel/framework", "laravel"],
  ["php", "php"],
]);

const IMPORT_TECHNOLOGIES = new Map<string, TechnologyId>([...NPM_TECHNOLOGIES, ["@angular/common", "angular"]]);
const UNKNOWN_VERSION = { kind: "unknown" } as const;

interface IWorkspaceTechnologyEvidence {
  readonly relativePath: string;
  readonly technologies: Map<TechnologyId, Map<string, Evidence>>;
  readonly observedHttp: Map<ClientHttpMechanism, ObservedHttp>;
}

function recordEvidence(
  workspace: IWorkspaceTechnologyEvidence,
  id: TechnologyId,
  evidence: Evidence,
): void {
  const entries = workspace.technologies.get(id) ?? new Map<string, Evidence>();
  // One source example per technology and dependency keeps large reports readable.
  const sample = evidence.source === "source-file" || evidence.source === "import";
  const key = JSON.stringify([evidence.source, evidence.dependency, sample ? undefined : evidence.file, evidence.version]);
  if (!entries.has(key)) entries.set(key, evidence);
  workspace.technologies.set(id, entries);
}

function recordManifest(
  workspace: IWorkspaceTechnologyEvidence,
  file: string,
  id: TechnologyId,
  dependency: string,
  declared: readonly string[],
): void {
  for (const value of declared) {
    const constraint = publicVersionConstraint(value);
    recordEvidence(workspace, id, {
      source: "manifest", file, dependency,
      version: constraint === undefined ? UNKNOWN_VERSION : { kind: "declared", value: constraint },
    });
  }
}

async function collectManifestEvidence(
  workspace: IWorkspaceTechnologyEvidence,
  metadata: (file: string) => Promise<TechnologyMetadata>,
): Promise<void> {
  const path = (file: string) => joinPosix(workspace.relativePath, file);
  const npmFile = path("package.json");
  const composerFile = path("composer.json");
  const [npm, composer] = await Promise.all([metadata(npmFile), metadata(composerFile)]);

  for (const [dependency, id] of NPM_TECHNOLOGIES) {
    const declared = dependencyDeclarations(npm?.value, dependency, "npm");
    if (!declared.length) continue;
    recordManifest(workspace, npmFile, id, dependency, declared);
    for (const [name, resolveVersion] of [["package-lock.json", npmLockedVersion], ["bun.lock", bunLockedVersion]] as const) {
      const localFile = path(name);
      const localLock = await metadata(localFile);
      const file = localLock === undefined ? name : localFile;
      const lock = localLock ?? await metadata(name);
      const scope = localLock === undefined ? workspace.relativePath : "";
      const resolved = resolveVersion(lock?.value, scope, dependency, declared);
      if (resolved) recordEvidence(workspace, id, {
        source: "lockfile", file, dependency, version: { kind: "resolved", value: resolved },
      });
    }
  }

  for (const [dependency, id] of COMPOSER_TECHNOLOGIES) {
    const declared = dependencyDeclarations(composer?.value, dependency, "composer");
    if (!declared.length) continue;
    recordManifest(workspace, composerFile, id, dependency, declared);
    const file = path("composer.lock");
    for (const value of composerLockedVersions((await metadata(file))?.value, dependency)) {
      recordEvidence(workspace, id, { source: "lockfile", file, dependency, version: { kind: "resolved", value } });
    }
  }
}

function sourceTechnology(file: IIndexedFile): TechnologyId | undefined {
  switch (file.language) {
    case "typescript":
    case "tsx":
      return "typescript";
    case "javascript":
    case "jsx":
      return "javascript";
    case "php":
      return "php";
    default:
      return undefined;
  }
}

function registryPackage(specifier: string): string {
  const segments = specifier.split("/");
  return specifier.startsWith("@") ? segments.slice(0, 2).join("/") : segments[0] ?? "";
}

async function staticImportSources(index: ProjectIndex, file: IIndexedFile): Promise<string[]> {
  if (!isAstCapable(file.language)) return [];
  try {
    const ast = index.astFor(file.relPath);
    if (!ast) {
      const source = await readSourceText(file.absPath);
      return parseWithProgram(source, file.relPath).tsFile.imports.map(({ source: specifier }) => specifier);
    }
    if (readArray(ast, "errors")?.length) return [];
    return (readArray(readObject(ast, "program"), "body") ?? []).flatMap((node) => {
      if (readString(node, "type") !== "ImportDeclaration") return [];
      const source = readString(readObject(node, "source"), "value");
      return source ? [source] : [];
    });
  } catch {
    return [];
  }
}

/** Scan contained local files once and attribute findings to their nearest known workspace. */
export async function inspectProjectTechnologies(
  root: string,
  workspacePaths: readonly string[],
): Promise<ProjectTechnologyInventory> {
  const paths = [...new Set(["", ...workspacePaths])].sort();
  const groups = paths.map((relativePath): IWorkspaceTechnologyEvidence => ({
    relativePath, technologies: new Map(), observedHttp: new Map(),
  }));
  const deepestFirst = [...groups].sort((left, right) => right.relativePath.length - left.relativePath.length);
  const owner = (file: string) => deepestFirst.find(({ relativePath }) =>
    relativePath === "" || file.startsWith(`${relativePath}/`));
  const pending = new Map<string, Promise<TechnologyMetadata>>();
  const metadata = (file: string) => {
    const load = pending.get(file) ?? readTechnologyMetadata(root, file);
    pending.set(file, load);
    return load;
  };
  const index = await ProjectIndex.open(root, {
    followSymlinks: false,
    matchFile: (name) => /\.(?:[cm]?[jt]s|[jt]sx|php|vue|html)$/iu.test(name),
  });
  try {
    await Promise.all(groups.map((group) => collectManifestEvidence(group, metadata)));
    const { usages } = await scanClientConsumption(index);

    for (const usage of usages) {
      if (usage.unresolvedReason === "shadowed-client" || usage.unresolvedReason === "unresolved-alias" ||
        usage.unresolvedReason === "uncertain-lifecycle") continue;
      const id = usage.evidence.recognizer;
      const { file } = usage.location;
      const group = owner(file);
      const previous = group?.observedHttp.get(id);
      if (previous === undefined || file < previous.file) {
        group?.observedHttp.set(id, { id, ...CLIENT_HTTP_MECHANISMS[id], file });
      }
    }

    const files = [...index.files()].sort((left, right) => left.relPath < right.relPath ? -1 : left.relPath > right.relPath ? 1 : 0);
    for (const file of files) {
      const group = owner(file.relPath);
      if (!group) continue;
      const language = sourceTechnology(file);
      if (language) recordEvidence(group, language, {
        file: file.relPath, source: "source-file", version: UNKNOWN_VERSION,
      });
      for (const specifier of await staticImportSources(index, file)) {
        const dependency = registryPackage(specifier);
        const id = IMPORT_TECHNOLOGIES.get(dependency);
        if (id) recordEvidence(group, id, {
          file: file.relPath, source: "import", dependency, version: UNKNOWN_VERSION,
        });
      }
    }
  } finally {
    index.close();
  }

  return groups.map(({ relativePath, technologies, observedHttp }) => ({
    relativePath,
    technologies: [...technologies].sort(([left], [right]) => left.localeCompare(right, "en"))
      .map(([id, evidence]) => ({ id, ...PROJECT_TECHNOLOGIES[id], evidence: [...evidence.values()] })),
    observedHttp: [...observedHttp.values()].sort((left, right) => left.id.localeCompare(right.id, "en")),
  }));
}
