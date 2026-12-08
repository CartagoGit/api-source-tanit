/**
 * `buildLanguageIR(source, filename)` — x00048 S3 (a00016 S6.d).
 *
 * Aggregate the LanguageIR with a **single Babel parse per file**.
 *
 * Context
 * ────────
 * The TS-flavored scanners consume four LanguageIR primitives:
 *
 *   - `IRouteCallExpression[]`  — `collectMethodCallsFromSource`
 *   - `IConstantBinding[]`      — `collectConstantsFromSource`
 *   - `IImportBinding[]`        — `collectAliases` (internal walker)
 *   - `IReexport[]`             — `collectReexports` (internal walker)
 *
 * Each one opened its own `babelParse()` over the same file:
 * 4 parses per file. With hundreds of files per project and 6
 * TS scanners, that is thousands of redundant parses per scan.
 *
 * This helper parses once and feeds the AST-level walkers of
 * every collector (`collectMethodCallsFromProgram`,
 * `collectConstantsFromProgram`, `collectAliasesFromBody`,
 * `collectReexportsFromBody`). The emission rule of each
 * collector still lives in its own module — only the AST is
 * shared here.
 *
 * Why a thin wrapper, not a unified walker
 * ────────────────────────────────────────────────
 * Every walker is parameterized over its own accumulator and
 * its tests (28+ specs) exercise it in isolation with synthetic
 * sources. Merging them would lose that coverage without gaining
 * anything: the benefit of the single parse is the **shared AST**,
 * not the shared walker.
 *
 * Diagnostics
 * ────────────
 * If Babel cannot parse the file, the reason goes into
 * `diagnostics` (if it is passed) and the result is an empty
 * `ILanguageIR`. Same degradation contract as
 * `collectMethodCallsFromSource` and `parseModule`: no noise, no
 * aborting the scan.
 *
 * Usage
 * ───
 * ```ts
 * const ir = buildLanguageIR(raw, file, diagnostics);
 * const propagated = propagateConstants(ir.calls, ir.bindings);
 * const resolved = resolveCallee(propagated, ir.aliases, ir.reexports);
 * ```
 */
import { parse as babelParse, type ParserPlugin } from "@babel/parser";

import type { IParseDiagnostic } from "../../contracts/interfaces/core/scanner.interface.js";
import type {
  IImportBinding,
  ILanguageIR,
  IReexport,
} from "../../contracts/interfaces/core/language-ir.interface.js";
import { collectMethodCallsFromProgram } from "./collect-method-calls.helper.js";
import { collectConstantsFromProgram } from "./collect-constants.helper.js";
import { collectAliasesFromBody, collectReexportsFromBody } from "./symbol-resolver.helper.js";

// `ILanguageIR` vive en contracts (r00007); se re-exporta aquí para
// comodidad de los scanners, pero la fuente de verdad es el contrato.
export type { ILanguageIR };

function isJsxFile(filename: string): boolean {
  return /\.(tsx|jsx)$/.test(filename);
}

/**
 * Minimally typed Babel node. Structurally compatible with the
 * collectors' internal `BabelNode` (`type: string` + permissive
 * index): it can be passed to `collectAliasesFromBody` /
 * `collectReexportsFromBody` without any cast.
 *
 * It is the same documented pattern as in `symbol-resolver.helper.ts`
 * and `collect-method-calls.helper.ts`: we do not drag `@babel/types`
 * (~2500 dependency types) in; the walkers read only the fields they
 * inspect and the permissive index leaves the rest as `unknown`.
 */
interface BabelNodeLite {
  readonly type: string;
  readonly [key: string]: unknown;
}

/**
 * Permissive Babel node cast — the same documented pattern as in
 * `symbol-resolver.helper.ts` and `collect-method-calls.helper.ts`:
 * we do not drag `@babel/types` (~2500 dependency types) in; the
 * walkers read only the fields they inspect and the permissive
 * index leaves the rest as `unknown`.
 */
function asNode(value: unknown): BabelNodeLite {
  return value as BabelNodeLite;
}

function asNodeArray(value: unknown): ReadonlyArray<BabelNodeLite> {
  return Array.isArray(value) ? (value as ReadonlyArray<BabelNodeLite>) : [];
}

/**
 * It parses `source` once and runs the four AST-level collectors
 * over the same `Program`.
 *
 * The Babel configuration (plugins `typescript` + `decorators`,
 * conditional `jsx`, `errorRecovery`, `sourceType: module`) is the
 * SAME one that `collectMethodCallsFromSource` uses — the only one of
 * the four that historically added `jsx` by extension. The other
 * three accept the same superset without a problem: extra plugins do
 * not change the AST of a file that does not use them.
 */
export function buildLanguageIR(
  source: string,
  filename: string,
  diagnostics?: Array<IParseDiagnostic>,
): ILanguageIR {
  const plugins: ParserPlugin[] = ["typescript", "decorators"];
  if (isJsxFile(filename)) plugins.push("jsx");

  let program: unknown;
  try {
    const ast = babelParse(source, {
      sourceType: "module",
      allowImportExportEverywhere: true,
      plugins: [...plugins],
      errorRecovery: true,
    });
    program = ast.program;
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    diagnostics?.push({ file: filename, severity: "error", reason });
    return { calls: [], bindings: [], aliases: [], reexports: [] };
  }

  return buildLanguageIRFromProgram(program, filename);
}

/**
 * AST-level variant (x00048 S3): it takes an already parsed Babel
 * `Program` — the one that the frontend's `parseModuleWithProgram`
 * returns — and runs the four collectors without parsing again.
 *
 * This is the REAL single-parse path in the scanners: the frontend
 * parses once (`parseModuleWithProgram`), consumes its body for the
 * `TSFile` (assignments, decorators, classes…) and hands the same
 * `Program` to this helper, which feeds the LanguageIR walkers.
 * One file = one parse, period.
 */
export function buildLanguageIRFromProgram(
  program: unknown,
  filename: string,
): ILanguageIR {
  const prog = asNode(program);
  const body = asNodeArray(prog["body"]);

  return {
    calls: collectMethodCallsFromProgram(prog, filename),
    bindings: collectConstantsFromProgram(prog, filename),
    aliases: runAliasesCollector(body, filename),
    reexports: runReexportsCollector(body, filename),
  };
}

/**
 * `collectAliasesFromBody` receives `(body, sourceFile, out)` and mutates
 * `out`. This wrapper gives it the functional shape that
 * `buildLanguageIR` consumes without changing the collector's signature
 * (its tests still exercise it directly).
 */
function runAliasesCollector(
  body: ReadonlyArray<BabelNodeLite>,
  filename: string,
): IImportBinding[] {
  const out: IImportBinding[] = [];
  collectAliasesFromBody(body, filename, out);
  return out;
}

/** The counterpart of `runAliasesCollector` for reexports. */
function runReexportsCollector(
  body: ReadonlyArray<BabelNodeLite>,
  filename: string,
): IReexport[] {
  const out: IReexport[] = [];
  collectReexportsFromBody(body, filename, out);
  return out;
}