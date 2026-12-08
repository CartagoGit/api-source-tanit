# Project-specific agent bootstrap — `api-source-tanit`

> **This file is the project-specific extension of**
> [`UNIVERSAL-AGENT-BOOTSTRAP.md`](UNIVERSAL-AGENT-BOOTSTRAP.md)
> (the **universal bootstrap**, vendored from upstream `@delendai/core`
> so this repository is self-contained).
>
> **Read order**: read the universal bootstrap first, then this file.
> The universal bootstrap defines the agent contract; this file adds
> the Tanit-specific shapes, naming, and rules.
>
> **Conflict policy**: where this file and the universal bootstrap
> disagree, **the universal bootstrap wins**, except for the rules
> explicitly marked "**project override**" in §3 below. Those override
> the corresponding universal rule on purpose — this project chose them
> deliberately.
>
> Every host file in this repo (`.github/copilot-instructions.md`,
> `.github/agents/*.agent.md`, `AGENTS.md`, `CLAUDE.md`,
> `.claude/agents/*.md`) points here, **not** to the universal
> bootstrap directly, and **never** to a path outside this repository.
>
**Agnostic / portable rule:** Tanit runs without DelendAI. Its optional
integration lives in `integrations/delendai/`; product code must not import
it. MCP clients launch the machine's global stable `delendai mcp ...`
(installed once per machine with `bun run --cwd <DelendAI clone> install:stable`).
**This repository does not configure that runtime**: the plugin declares
`@delendai/core` as an optional peer and the host that loads it resolves that
import against the core it is running, so installing Tanit never verifies,
relinks or reconfigures the DelendAI installation, and no version of it is
pinned here. Never use a moving sibling checkout. Installation is documented in `integrations/delendai/README.md`.
No committed launch configuration contains a machine path.

---

## 1. Orient first — universal rules still apply

The delendai MCP server is the live source of truth for what is
loaded. The orientation calls in the universal bootstrap apply
unchanged:

```text
delendai_overview { compact: true }
delendai_agent_catalog { mode: "compact" }
delendai_proposals_auto_work          # when an implementation task
```

Do not crawl the filesystem to rediscover what the server already
returned.

## 2. Universal invariants — copied by reference

These are **NOT redefined here** because the universal bootstrap is
the single source of truth and re-stating them invites drift:

- Tool/skill/proposal IDs must come from the server, not from
  hardcoded lists (universal §6 invariant).
- Agents and tools invoke shell through `bash`, never `zsh` or `sh`
  (universal §6 invariant).
- No `process.cwd()` in engines (universal §6 invariant; mirrored
  by `scripts/gates/lint-tool-no-process.script.ts` per p00011).
- Conventional Commits; `bun run validate` is the DoD gate
  (universal §5). The scoped-validation exception for work units is
  defined in §5 below.
- One atomic slice per turn; minimal validation; trust the MCP
  payload over local re-derivation (universal §4).
- Every public tool declares an `outputSchema` (universal §6).
- Code quality (SOLID, Clean Code, reusable, narrow interfaces,
  dependency injection) is the non-negotiable default
  (universal §6).
- Every agent must hold an `agent_lock` for the files it edits
  when lock tooling is loaded (universal §6).

If any of those rules ever feels wrong for this project, edit this
file (§3 below) and explicitly mark the change as a **project
override**. Do not edit them silently.

## 3. Project overrides and additions — Tanit

These rules apply **only** in this workspace. They extend or replace
the corresponding universal rule on purpose. Each override cites the
universal rule it replaces, so the divergence is auditable.

### 3.1 Plugin tool naming

Tanit tools derive their qualified names from `ctx.namespacePrefix` and their
short tool IDs. The [plugin registration](../../integrations/delendai/src/index.ts)
provides the implementation. Activate `tanit` and consult the live server
catalog for the currently available tools and their qualified names.
The [proposal index](proposals/INDEX.md) tracks d00005 for this documentation.

### 3.2 Tool `registerTool` shape — **project-specific**

`server.registerTool(name, opts, handler)` requires:

- `name` — the **fully qualified** id (see §3.1), not the short `id`.
- `opts.inputSchema` — the zod object schema (`z.object({...})`), the
  same shape the host's own plugins pass.
- `opts.outputSchema` — **mandatory**, same shape. This is the universal
  §6 invariant; `bun run lint:mcp-surface` enforces it.
- `opts.description` — full description for the MCP client (markdown
  allowed; ≤ ~240 chars preferred).
- Neither schema may use `z.any()` or `z.unknown()` at the root. A
  schema that accepts anything is the absence of a contract with extra
  steps, and the gate rejects it.

The output schema describes the **success** payload and pins
`ok: z.literal(true)`. Failure has its own universal envelope —
`toolError` returns `{ ok: false, error: { reason, nextAction? } }` and
sets `isError` — so no tool repeats that shape. Keep `ok` for "the tool
ran" and add a separate field (`valid`, `passed`, …) for "the result was
good": conflating them made `validate` report a stale collection as a
tool failure.

Types are derived from the schemas with `z.infer`. A hand-written
interface next to a schema is two sources of truth, and they separate:
`summary` declared six fields while returning eighteen.

> **This section used to require `.shape`** ("the raw shape, not the
> wrapped `z.object({...})`"). The host's own plugins pass the wrapped
> object and so does this one. Corrected in the 2026-08-08 audit.

### 3.2.1 Effects and write root — the registration contract

The registration each `*.tool.ts` returns carries two fields the host
reads **before** it registers anything:

- `effects` — what the tool can do beyond reading: `"write"`,
  `"spawn"`, `"network"`, `"destructive"`. A read-only tool declares
  none.
- `writeRoot` — **where the writes land**, when the tool declares
  `"write"`. The accepted roots are `"caller-checkout"`,
  `"repository"`, `"host-state"`, `"server"` and `"remote"`.

A tool that writes and declares no root **does not boot**: the host
plans the registration sequence and refuses the sequence, the server
MCP dies while starting, and the editor reports "the server stopped
while handling this request" with the reason buried in the server's
stderr. This is a boot failure, not a warning, so
`bun run lint:mcp-surface` checks it (check 5) and
`integrations/delendai/tests/integration/plugin-boot.spec.ts` asserts
it per tool.

Which root each tool declares here:

| Tool | Root | Why |
|---|---|---|
| `generate` | `server` | The collection lands in the project tanit documents: the server's own root unless the caller names another one. |
| `init` | `server` | `config.constant.ts` and `endpoints.constant.ts` land in that same project. |
| `push` | `remote` | The collection is created or updated in the Postman workspace; nothing lands on this machine. |

**Do not declare `"caller-checkout"` while the writes do not follow
the caller.** That root is a promise: the tool reads, writes and
spawns in the working tree the call names. This plugin resolves its
paths from its options and the call's arguments, and its runner
spawns in the server's root — so it would be a declaration the
behaviour does not keep. The host's own rule is that a root which does
not follow is not declared: such a tool declares the root it writes
to today, until a change makes it follow.

### 3.3 Zod version

Both plugins pin `zod: ^4.4.3`, aligned with `@delendai/core`.
The `^3.x` standard API (`~standard`, `~validate`) is required by
`ZodRawShapeCompat`. Downgrading to 3.x breaks S2 of p00013.

### 3.4 Agents — no bespoke agents, **project override** of universal §6

**Do not add bespoke agents** (e.g. `tanit-builder`)
under `.github/agents/` or `.claude/agents/`. The 5 canonical agents
(orchestrator + proposal_guardian + implementation_runner +
delivery_verifier + technical_investigator) are the only ones this
workspace registers.

Adding a bespoke 6th agent is **unreachable from `auto_work`**,
because the host runtime only knows the 5 canonical slots. Bespoke
agents also duplicate the SoT (universal §6: "every agent is a
pointer; the contract lives in the MCP server").

If you think you need a 6th, open a proposal in
`docs/delendai/proposals/ready/` explaining the dispatch path. If
accepted, the scaffolder regenerates the 5 + 1 set; the body remains
a pointer.

### 3.5 File naming and folder layout

| Folder | Suffix | Example |
| --- | --- | --- |
| `packages/contracts/interfaces/` | `*.interface.ts` | `packages/contracts/interfaces/core/scanner.interface.ts` |
| `packages/contracts/constants/` | `*.constant.ts` | `packages/contracts/constants/core/postman.constant.ts` |
| `packages/core/helpers/` | `*.helper.ts` | `packages/core/helpers/uri.helper.ts` |
| `packages/core/` | `*.service.ts` / `*.pipeline.ts` / `*.orchestrator.ts` / `*.adapter.ts` | `packages/core/discovery/generation.pipeline.ts` |
| `packages/core/exporters/` | `*.exporter.ts` | `packages/core/exporters/openapi.exporter.ts` |
| `packages/frameworks/` | `*.scanner.ts` / `*.registry.ts` | `packages/frameworks/scanners/express.scanner.ts` |
| `packages/cli/commands/` | `*.script.ts` | `packages/cli/commands/generate.script.ts` |
| `integrations/*/src/lib/tools/` | `*.tool.ts` | `integrations/delendai/src/lib/tools/generate.tool.ts` |
| `docs/delendai/proposals/ready/` | `<kind><NNNNN>-<slug>.md` directly in `ready/` | `x00001-contratos-de-la-superficie-mcp.md` |

The full table, derived from what `lint:naming` enforces, lives in
[`docs/NAMING.md`](../NAMING.md#suffixes-per-folder). New proposal ids
take a **kind prefix** (`a`, `x`, `r`, `d`, `f`, `t`…); the old `p`
prefix is a read-only alias the server no longer allocates.

Service → runtime-safe (no `plugin/` imports). Helper → pure
functions only, no I/O. Tool → one tool per file.

**Types and constants live in `packages/contracts/`, nowhere else.**
Not a style preference — a measured one. With the type next to the
function that introduced it, using the type drags in the implementation:
the web UI imported `IProjectSummary` from `core/discovery/summary.service`,
so *typing* a summary pulled the whole pipeline; the MCP plugin imported
the framework catalog from `frameworks/index`, dragging all 21 scanners,
to declare a `z.enum` of 21 strings.

Worse, nothing stops duplication: `SummaryOutputSchema` re-declared
`IProjectSummary` with zod, the two drifted, and the schema claimed 6
fields while the handler returned 18.

`bun run lint:contracts` enforces it. Two things are **not** contracts
even though they use `const` — an asset the program serves verbatim
(`UI_HTML`) and a composition root of instantiated objects
(`DEFAULT_REGISTRY`). Both are declared in the gate's `EXCEPTIONS`
**with a written reason**; the gate also fails when an exception stops
being needed. See [`packages/contracts/README.md`](../../packages/contracts/README.md).

### 3.6 Plugin options

Plugin options live at
`delendai.config.json#plugins.tanit.options` and are
parsed by `TanitOptionsSchema` in
`integrations/delendai/src/lib/contracts/plugin.interface.ts`.

A new field:

- Must be optional (`.default(...)`) unless the plugin is broken
  without it.
- Must be self-describing (`.describe("<doc>")`).
- Must not be `z.any()`.

The [proposal index](proposals/INDEX.md) tracks x00104. The temporary
`picomatch` replacement must stay pinned to reviewed bytes until an official
patched release passes the existing dependency audit and full validation.

### 3.7 MCP server launch and project identity

The canonical project registration is **`DelendAI:api-source-tanit`**: the
runtime derives the label from the published package name, so the one the
hosts launch and the one the runtime repairs on every boot are the same.
`.mcp.json` is the source for client configuration; `bun run mcp:sync`
derives `.vscode/mcp.json` and `.codex/config.toml`.
The [proposal index](proposals/INDEX.md) tracks Codex MCP startup. The
generated TOML lets Codex resolve relative arguments from the thread
workspace. VS Code derives the lowercase permission reference
`delendai:api-source-tanit/*` from the canonical label. `bun run lint:mcp-server-key` verifies registration
and grant agreement, including names containing colons.

**The shape of a unit's ref is declared once**, in `delendai.config.json`
(`development.branches.workRefTemplate`). The git guard and the `delendai`
command read that same file, so the one that writes a ref and the one that
refuses a malformed one name it the same way. A template declared anywhere
else leaves the guard and the runtime naming different refs, and
`delendai work enter` ends up refused by a ref it has just written.

**The guard and the commands are one installation.** The guard runs the
runtime `delendai` runs, not a second one: the runtime installs its own hooks
(`delendai guard install`) and points them at the entry point that runs the
command. This repository does not write that setting — the runtime owns it.
The [proposal index](proposals/INDEX.md) tracks the alignment.

`bun run gen:all` delegates to the existing client-config, proposal-index
and framework-table generators. `bun run gen:all:check` verifies those same
artifacts without writing them. These commands satisfy the pinned runtime
hooks while retaining each existing canonical input.

The installed `delendai` command launches `mcp` with the workspace and
`delendai.config.json`. It must be available on the host PATH. Contributors
may install the CLI from a published package or their chosen local checkout;
this repository does not require a particular checkout location or branch.

The optional integration is private and outside the product dependency graph.
Only the opt-in integration workflow validates it against DelendAI. The product
validation and distribution remain independent of it.

The identity and active rename audit is tracked in
[the canonical identity proposal](proposals/INDEX.md).

### 3.8 Framework scanners — the discovery contract

Discovery goes through **three** interfaces declared in
[`packages/contracts/interfaces/core/scanner.interface.ts`](../../packages/contracts/interfaces/core/scanner.interface.ts):

```ts
IProjectScanner        // is this my project?  detect() → 0..1, resolve()
IRouteScanner          // the routes, in a neutral format: scan() → ParsedRoute[]
IValidationSpecProvider // the rules of each route, if the framework declares them
```

A framework ships them as a bundle registered in
[`packages/frameworks/framework.registry.ts`](../../packages/frameworks/framework.registry.ts).
`discoverProject()` runs every registered `IProjectScanner`, scores them,
and keeps the winner — several can match at once, and that is what makes
a hybrid project work.

A new scanner ships with at least 4 cases in
`tests/frameworks/<framework>-scanner.spec.ts`, a mini fixture in
`tests/smoke-fixtures/<framework>-mini/`, and a full example project in
`examples/example-<framework>/` that `bun run validate:examples` checks.

**The core must never import from `frameworks/`.** That is the one line
separating "we are framework-agnostic" from "we say we are", and
`bun run lint:boundaries` enforces it.

> **This section used to describe an `IRouterAdapter`** with a
> `services/router-dispatcher.service.ts` and a
> `services/router-adapters/<framework>.parser.ts` layout. None of it
> exists: that architecture was replaced by the trio above. Corrected in
> the 2026-08-08 audit (`a00001`, finding 4).

### 3.9 Bootstrap files must stay in-repo — **project-specific**

| File | Role |
| --- | --- |
| `docs/delendai/UNIVERSAL-AGENT-BOOTSTRAP.md` | Vendored universal contract from `@delendai/core` |
| `docs/delendai/AGENT-BOOTSTRAP.md` | This file — project overrides only |

Host pointers (`AGENTS.md`, `CLAUDE.md`,
`.github/copilot-instructions.md`, `.github/agents/*`,
`.claude/agents/*`) must reference **only** this project bootstrap
path. Live tool/skill/proposal catalogs come from the MCP server
(`delendai_overview` / `delendai_agent_catalog`), never from a
sibling-repo generated markdown file.

### 3.10 Shared data and follow-up audit

The [proposal index](proposals/INDEX.md) tracks the workspace and folder picker.
Browser project selection browses and opens folders via the shared Application
API. Project navigation becomes available after a session opens.
The index also tracks x00130: folder browsing recovers when the local bridge is unavailable and explains backend and monorepo root selection.

The [proposal index](proposals/INDEX.md) tracks x00124: mobile menu and command-palette entry motion honor the user's reduced-motion preference.

The [proposal index](proposals/INDEX.md) tracks the Help screen. It lists the keyboard controls
that the shell and command palette handle and links to GitHub support.

The [proposal index](proposals/INDEX.md) tracks x00126: mounted shell views use the same reduced-motion-safe entry transition.
The index also tracks x00129: the workspace animates departure and arrival, and Overview uses the shared presentation.

The [proposal index](proposals/INDEX.md) tracks the app's appearance preferences.
Settings shows the active locale and previews persisted themes, including the system scheme.

The [proposal index](proposals/INDEX.md) tracks the shared presentation for project operations.
Operation pages explain the action and group controls, status, and results using the app theme.

The [proposal index](proposals/INDEX.md) tracks the app sidebar credits and shared
visual primitives. The app reads the project metadata and release version from
the sources used by the package and CLI.

The [proposal index](proposals/INDEX.md) tracks the responsive layouts for endpoint, service, history, diagnostics and export views.

The [proposal index](proposals/INDEX.md) tracks x00127: signature manifest membership uses a pipefail-safe exact-line check.

The [proposal index](proposals/INDEX.md) tracks export previews and consent.
The Export Center uses the backend's preview for the active session, destination
and selected formats. Older requests cannot change the current export state.

The [proposal index](proposals/INDEX.md) tracks the Tanit branding and binary layout.
`assets/icons/tanit.svg` is the shared artwork, and `bun run gen:brand` embeds
it into the standalone web interface. Platform builds use `dist/`.

The [proposal index](proposals/INDEX.md) tracks the per-platform binary scripts.
They build Linux or Windows directly, and the compiled UI scripts build Angular
into the same output directory and launch the bundled CLI.

The [proposal index](proposals/INDEX.md) tracks the portable Windows application.
`desktop:portable:windows` builds `dist/desktop/windows/Tanit.exe` and its
IPC sidecar. The native window launches the sidecar without a console.

The [proposal index](proposals/INDEX.md) tracks the Tanit 0.4.0 release
and the tag-triggered [release workflow](../RELEASE.md), whose promotion
is with a merge commit.
The index also tracks WiX prerelease compatibility. Windows builds use a numeric
MSI ProductVersion and retain the full SemVer in the application and NSIS.

The [proposal index](proposals/INDEX.md) tracks Windows OpenAPI route parity.
HTTP paths use POSIX separators across platforms. Filesystem resolution keeps
using the native path implementation.

The [proposal index](proposals/INDEX.md) uses the same delivery SHA reader as
proposal lint. DelendAI records new deliveries in `shipped-in`, and the reader
also preserves historical `shippedIn` entries.

The [proposal index](proposals/INDEX.md) tracks the scoped npm packlist proof.
The planner compares the Git manifests at the base and head. An isolated
`files` change runs the packlist regression, package validation, lint,
integration verification and audit. Other manifest fields and promotions
retain full validation.

The [proposal index](proposals/INDEX.md) tracks the Angular proof scope.
Modifications to Angular state or presentation with a contained consumer graph
run app typechecking, the Angular suite with changed-file and aggregate coverage,
production template compilation, lint and integration verification. Entry
points, host bridges, resources, mixed changes and uncertain scope use full
proof, as do integration and promotion builds.

The [2026-11-08 audit](AUDIT-2026-11-08.md) records the current architecture,
verified rename cleanup, and follow-up proposals for effective settings,
export destinations, Live subscriptions, shared generation/history and scan
coalescing. The live proposal catalog tracks their execution; archived states
remain unchanged when repairing malformed metadata. Terminal storage follows
the stable ID family used by the runtime reconciler; legacy IDs retain their
recorded kind. Semantic historical kinds are preserved.

The [proposal index](proposals/INDEX.md) tracks the standalone compiled UI startup fix.

The [proposal index](proposals/INDEX.md) tracks the compiled browser carrier.
`apisrc ui` serves Angular through the Application API HTTP bridge, including
the bridge's same-origin assets and request token. Without an Angular build it
serves the embedded interface with its existing routes.

The [proposal index](proposals/INDEX.md) tracks the CLI environment fix.
The project context, root selection and Watch use the shared alias resolver.
Explicit paths take precedence over `TANIT_PROJECT_ROOT` and
`TANIT_OUTPUT_DIR`, and inherited aliases remain valid.

The [proposal index](proposals/INDEX.md) tracks the external TypeScript
acceptance fix: ambient declarations have null initializers and must not
abort shared LanguageIR analysis or invent constant values.

The [proposal index](proposals/INDEX.md) tracks Express chained/default-export
router mounts, module-scoped identity and unresolved/cyclic mount diagnostics,
verified against the explicit method/path baseline of an external sample.

The [proposal index](proposals/INDEX.md) also tracks the asynchronous artifact
opening fix required by the delivery gate: tests isolate launchers and the CLI
opens the generated output using its injected context.

The [external corpus](../../tests/acceptance/external-corpus/README.md) records
reviewed upstream revisions and hashes; its offline runner compares the actual
CLI and Application API without executing third-party project scripts. Unknown
response/schema claims must remain separate from endpoint accuracy.

The [proposal index](proposals/INDEX.md) tracks exclusion of Rust build artifacts
from the npm package while preserving distributable sources and UI assets.

The [proposal index](proposals/INDEX.md) tracks the beta evidence update, which
distinguishes technical checks from human evaluation and signed desktop acceptance.
The [beta evidence](../BETA.md) also records integrated remote documentation
reading and compiled UI startup, while distinguishing product delivery from
formal proposal closure and external acceptance.

The [beta acceptance record](../BETA.md) links the canonical follow-ups for
external accuracy measurements, Swagger reconciliation, optional anonymous
enrichment and the Linux desktop dependency gate. Their acceptance criteria
keep static facts, documented evidence, unknowns and AI suggestions distinct.
Before continuing optional enrichment work, read the current provider findings
and eligibility limits in [AI-ENRICHMENT.md](../AI-ENRICHMENT.md).

The [proposal index](proposals/INDEX.md) tracks x00120: native desktop builds
compile the Angular frontend and sidecar from a clean checkout and use the
Tauri CLI pinned in the dependency lockfile. The installer workflow shares
that command across platforms.

The [proposal index](proposals/INDEX.md) tracks t00007: focused updater coverage
checks installer signatures independently of signed manifests and binds desktop
commands to version approval and verification before writing.

The [proposal index](proposals/INDEX.md) tracks x00107: a GPG detached receipt
requires its canonical regular `.sig` file when preparing artifact and checksum
metadata; it must never fall back to the installer or silently omit the signature.

The [proposal index](proposals/INDEX.md) tracks the signing-fixture clock
stability fix: freeze only ephemeral test key creation; product signing and
verification retain real time and isolated temporary key homes.

The [proposal index](proposals/INDEX.md) tracks the PR auto-merge repair:
GitHub's official GraphQL mutation, an expected-head guard, scoped write
permissions, and failures that remain visible to the delivery workflow.

The [proposal index](proposals/INDEX.md) tracks native Swagger reconciliation: raw
scanner observations retain source files and declared coverage limits before
merger precedence. Missing scanner coverage never establishes route absence.

The [proposal index](proposals/INDEX.md) tracks static frontend consumption discovery.
The plan separates observed client call sites, unresolved expressions, and confirmed matches with backend operations.
The index also tracks x00132: parameterized route identity governs concrete
client matches, declared OpenAPI contracts and opt-in consumer counts.

The [proposal index](proposals/INDEX.md) tracks x00103. Endpoint fusion and the
service graph must use the same service identity for overlapping HTTP
observations, while keeping workspaces and scanner evidence distinguishable.
The index also tracks x00131: per-service generation results preserve the match for that workspace.

## 4. Project invariants — local additions

These are not overrides; they are **local additions** that the
universal bootstrap does not mention because they are
Tanit-specific:

- **Workspace root comes from `ctx.workspace.toString()`**, not
  `process.cwd()`. Every tool receives it through the plugin's
  `register(ctx)` and passes it into the `build<V>ToolRegistration`
  builder. No tool reads the cwd.
- **`scripts/gates/lint-tool-no-process.script.ts`** enforces "no process.cwd /
  process.env in tools" (per p00011). It runs as part of
  `bun run validate` / lint.
- **Proposal workflow** is under `docs/delendai/proposals/`. Open
  new ones directly in `ready/` as `<kind><NNNNN>-<slug>.md` with
  `status: ready`; the orchestrator transitions them via the proposals
  plugin tools. Closed proposals are archived in `done/<kind>/`.

### 4.1 i18n completeness — x00037

Locale files in `packages/ui/i18n/locales/` MUST declare their
completion status in `_meta._completeness`. Three values:

- `"reference"` — the source-of-truth locale (`en.json`). Exactly
  one. The UI loader is free to use it as the fallback.
- `"complete"` — translated, distinct from `en.json`. Passes
  `bun run lint:i18n-completeness` by having at least one value
  different from the reference on a common key.
- `"experimental"` — placeholder, awaiting translation. **Required**
  for every locale whose content is currently byte-identical to the
  reference; without it the gate fails CI.

The gate (`scripts/gates/lint-i18n-completeness.script.ts`) compares
each locale against the reference using Jaccard-over-keys and
value-overlap on common keys. Placeholders are detected at 100%
value overlap and must carry `_completeness: "experimental"`. The
selector's future work is to honour `_completeness === "experimental"`
and hide the locale until translated; that is a UI concern tracked
separately.

Adding a new locale: pick the status that matches the actual
content. Adding a translation: change `_completeness` from
`"experimental"` to `"complete"`. There is no `"in_progress"`
because the gate does not measure partial coverage; partial
translations count as `"experimental"` until they're distinct enough
to fail the value-overlap test, at which point they should be
marked `"complete"`.

## 5. Definition of done — local deltas

For an implementation or review work unit, the local DoD is the
plan-aware `bun run validate` entrypoint: it runs the shared conservative
proof plan, exercises affected specs and changed-file coverage for a
known source scope, and writes the result to the validation journal when
invoked through `delendai validate`. Documentation-only changes still
run lint; uncertain scope, source graph gaps, structural changes,
detached worktrees, integration/release branches, and promotion CI run
the full gate. Use `bun run validate:full` for an explicit full run. This
is a project-specific exception to universal §5's full-validation DoD
for work units; integration, release, and promotion checks remain full.

Project-specific additions:

- **Commit and push when closing a task**: when a task or slice finishes with
  its gates green, the agent must create a Conventional Commits commit and
  push the current branch to its upstream. This is an explicit policy of the
  project and it prevails over any host default that expects an additional
  request to persist or publish the work.
  The changes of others that are in the worktree are left out through
  selective staging; they are not mixed into the commit nor reverted.
- Touched a tool? Bumped the matching `package.json#version` only
  when the tool surface changes (input/output schema, qualified
  name). Otherwise `0.1.x` semantic patch.
- Added a proposal? Linked it from the relevant section of this
  file (`§3.x`) so the rule index is current.
- Plugin boot is green via the portable launch form in §3.7 (published
  CLI preferred; temporary sibling host only for local pre-publish).
  Process must stay up under SIGTERM, exit 143, no `ReferenceError`
  or `Cannot find module` in stdout/stderr.
- No new committed references to paths outside this repository
  (sibling `../delendai/...` absolute machine paths, external
  host-hint markdown). Historical notes inside `proposals/done|blocked|retired`
  may retain past paths as archaeology only.

## 6. Where to next

- Universal bootstrap (vendored):
  [`UNIVERSAL-AGENT-BOOTSTRAP.md`](UNIVERSAL-AGENT-BOOTSTRAP.md).
- Plugin source: [`../../integrations/delendai/`](../../integrations/delendai/).
- Proposals queue: [`proposals/`](proposals/).
- Live catalog: call `delendai_overview` / `delendai_agent_catalog`
  — do not link generated host-hint files from another repo.
