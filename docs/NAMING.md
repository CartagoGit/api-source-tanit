# Names

One place with every name in the project and what rules over which.
It existed because there were three at once — `postman-from-routes`,
`postman-exporter`, `export-to-postman` — and none of them said which was
the right one. The current brand decision (Tanit / `api-source-tanit`)
closes that door: the name already describes the full product category
(API Source Discovery) and not a single function.

## What was decided

| What | Name | Where it lives |
| --- | --- | --- |
| Product / repository | `api-source-tanit` | repo name, `package.json` |
| Canonical binary | **`apisrc`** | `package.json` → `bin` |
| DelendAI plugin | `tanit` | `src/index.ts` → `plugin.name` |
| Plugin package (internal) | `tanit-delendai-integration` | `integrations/delendai/package.json` — `"private": true`, NOT published |
| MCP tools | `delendai_tanit_<tool>` | the host builds them |
| Output folder | `tanit/` | `OUTPUT_DIR_NAME` |
| Env var prefix | `TANIT_` | `TANIT_PROJECT_ROOT`, `TANIT_OUTPUT_DIR`… |

## Why `apisrc` for the binary

`export-to-postman` is 17 characters long. A binary like that adds
friction in scripts, Makefiles, CI and above all when you say it out
loud. The transition went through `expostman` (9 chars) — see
[p00025](delendai/proposals/done/feats/p00025-nombre-corto-producto-y-bin.md) —
and landed on `apisrc` (6 chars), which describes the category (API
source) without anchoring the product to a single exporter.

## Why the plugin is called `tanit` and not `api-source-tanit`

MCP tools are registered as `<host>_<plugin>_<tool>`. With the long name
they came out like this:

```
delendai_api-source-tanit_generate
```

30 characters to invoke a tool from an agent. With the short one:

```
delendai_tanit_generate
```

The `delendai_` prefix already says which host it is; the plugin name
does not need to repeat the whole phrase. The change from `expostman` to
`tanit` happened because **Tanit no longer describes a Postman exporter**:
the category includes Insomnia, OpenAPI, HAR and others, so the plugin
name must be the product brand, not the historical binary name.

## Why the plugin lives in `integrations/delendai/`

Since x00041 the plugin is an **external integration** with the DelendAI
MCP host, not part of the Tanit product. The CLI, the binary and the UI
work without it. The folder under `integrations/` says **which host** the
integration is for, and it stays out of `workspaces`, of `files` and of
the product's main CI (x00045).

## Suffixes per folder

`lint:naming` imposes the list, and **this table is derived from it**: if
the two stop matching, the gate wins and this is wrong.

| Folder | Suffixes | What lives there |
| --- | --- | --- |
| `packages/contracts/interfaces/` | `.interface.ts`, `.d.ts` | Shared interfaces and types |
| `packages/contracts/constants/` | `.constant.ts` | Shared constants |
| `packages/core/helpers/` | `.helper.ts` | Pure functions, no state and no I/O |
| `packages/core/exporters/` | `.exporter.ts`, `.service.ts` | One output format per file |
| `packages/core/` (the rest) | `.service.ts`, `.pipeline.ts`, `.orchestrator.ts`, `.adapter.ts` | The agnostic core |
| `packages/frameworks/` | `.scanner.ts`, `.service.ts`, `.helper.ts`, `.registry.ts` | The specifics of each framework |
| `packages/cli/` | `.script.ts`, `.constant.ts` | The dispatcher and one file per command |
| `packages/ui/` | `.script.ts`, `.helper.ts`, `.constant.ts` | The assistant and what it draws in the terminal |
| `packages/plugins/*/src/lib/tools/` | `.tool.ts` | One MCP tool per file |
| `scripts/` | `.script.ts`, `.constant.ts` | Repo tooling: gates and build |
| `scripts/helpers/` | `.helper.ts` | Utilities shared by the tooling |
| `tests/**` | `.spec.ts`, `.test.ts` | `.spec` for unit tests, `.test` for what starts processes |

### Why `.pipeline`, `.orchestrator`, `.adapter` and `.exporter`

They could all be `.service.ts` and the gate would pass just the same.
They are not, because **the suffix is the first thing you read in a
file**, and in `packages/core/` there are fifteen services: calling the
generation pipeline a `.service` would hide it among them.

Each one names a kind of module with a meaning of its own:

- `.pipeline` — orchestrates a sequence of phases from start to finish.
- `.orchestrator` — chooses between collaborators and keeps one.
- `.adapter` — translates between two contracts, without business logic.
- `.exporter` — implements `IExportTarget`: the catalog to **one** format.

These four were not documented anywhere until the 2026-08-08 audit:
`lint:naming` knew them and the documentation did not, so anybody adding
a new exporter had nowhere to look.

## What is NOT renamed

The prose of closed proposals (`done/`, `retired/`, `blocked/`) is kept
as a historical record. The canonical audits live in
`docs/delendai/proposals/done/audits/`, with `id`, `kind: audit`, `status:
done` and an indexed path. `docs/delendai/audits/` stays reserved for raw
reports not yet turned into a proposal.

## If one has to be changed

Start here, change the table, and then look for the old name across the
whole repo excluding the closed proposals:

```sh
grep -rn "<old-name>" --include="*.ts" --include="*.json" --include="*.md" . \
  --exclude-dir=node_modules --exclude-dir=dist \
  | grep -v "proposals/\(done\|retired\|blocked\)/"
```

## Tanit decision (2026-09-04)

The rebrand from `export-to-postman` → Tanit / `api-source-tanit` /
`apisrc` / `delendai_tanit` / `tanit/` was decided on 2026-09-04 and
implemented as [`b00001`](delendai/proposals/done/breakings/b00001-rebrand-tanit-el-proyecto-pasa-de-export-to-postman-a-tanit-api-source-discovery.md)
(slices S1–S7). The full rename table and the rationale are in that
proposal.

This decision supersedes [`p00025`](delendai/proposals/done/feats/p00025-nombre-corto-producto-y-bin.md),
which introduced `expostman` as a short bin alias but kept the project
name anchored to "Postman". `p00025` stays in the archive (`done/`) as
the archaeology of how the short bin was first chosen — the rename to
Tanit is the next step, not a contradiction.
