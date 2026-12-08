---
id: c-6c0ccd44
title: "Quitar la convención propia del INDEX de propuestas y usar la de delendai"
kind: chore
status: ready
type: proposal
track: general
date: 2026-12-08
delendai-version: 0.4.13
createdAt: 2026-12-08T13:39:45.133Z
---

# c-6c0ccd44 — Quitar la convención propia del INDEX de propuestas y usar la de delendai

## goal

docs/delendai/proposals/INDEX.md deja de generarse: pasa a página estática que remite a delendai (carpetas por estado, `delendai proposals`), y desaparecen gen-index, sus scripts y sus checks, que hacían fallar los joins de deliver.

## why

INDEX.md se genera con un script propio del proyecto y cada unidad que cambia una propuesta lo reescribe: dos unidades en paralelo chocan siempre en él y el join de deliver falla (`INDEX.md is out of date`, rc=4). delendai ya ordena las propuestas por carpeta de estado y las sirve; el índice duplica esa fuente.

## non-goals

- Tocar las propuestas en done/ que mencionan el INDEX como historia
- Cambiar docs/API.md u otros derivados

## slices

- global_gate: none

### S1 — INDEX estático y fuera gen-index
- **Status**: pending
- **Files**: `docs/delendai/proposals/INDEX.md`, `scripts/gates/lint-proposals.script.ts`, `tests/cli/lint-proposals.spec.ts`, `tests/scripts-gates/proposal-frontmatter.spec.ts`, `package.json`, `CONTRIBUTING.md`
- **Gate**: none
- **Decisions**: none
- acceptance:
  - "`bun run lint:proposals` sale 0 sin regenerar nada"
  - "`bun run gen:all:check` no menciona gen-index"
  - "scripts/gates/gen-index.script.ts y tests/cli/gen-index.spec.ts eliminados (registrado en el commit)"

## acceptance

- `bun run lint:proposals` sale 0 sin regenerar nada
- `bun run gen:all:check` no menciona gen-index
- scripts/gates/gen-index.script.ts y tests/cli/gen-index.spec.ts eliminados (registrado en el commit)

## Ledger

Contributions to the proposal as a whole, one record per line.
- ledger: {"activeMs":152339,"agent":"claude-opus-5-5","at":"2026-12-08T13:40:04.661Z","generation":1,"models":[{"model":"claude-opus-5-5","role":"primary"}],"outcome":"accepted","phase":"create","unit":"wip/claude-opus-5-5/create/c-6c0ccd44-all-g1/drop-proposals-index","wallMs":152339}
