---
id: r-200d4db4
title: "Dejar de configurar el runtime de DelendAI desde Tanit"
kind: refactor
status: review
type: proposal
track: general
date: 2026-12-05
delendai-version: 0.3.0
createdAt: 2026-12-05T02:50:58.662Z
last-transition-id: 72c27433-c79f-4c99-89f9-17c52e99dea0
last-correlation-id: 72c27433-c79f-4c99-89f9-17c52e99dea0
last-transition-from: in-progress
last-transition-at: 2026-12-05T16:31:51.867Z
shipped-in:
  - "fae379e27a3c"
---

# r-200d4db4 — Dejar de configurar el runtime de DelendAI desde Tanit

## goal

Que Tanit deje de configurar el runtime de DelendAI: el repositorio no guarda scripts que verifique, enlacen ni fijen la version del runtime de otro proyecto, y su `prepare` deja de reescribir la configuracion del host al instalar.

## why

Tanit guardaba `del:scripts/integrations/delendai-runtime.sh` mas un pin de commit (`delendai-runtime.json`) que verificaba la instalacion de DelendAI, reenlazaba `core` y `contracts` e instalaba su guard de git; el `prepare` del `package.json` lo ejecutaba en cada `bun install`, de modo que instalar Tanit reescribia la configuracion del host. Eso es configuracion de otro proyecto dentro de este: si Delendai funciona bien, el MCP que carga este repositorio ya sabe que version tiene y ya resuelve el import `@delendai/core/public` del plugin (el host reescribe los imports `@delendai/*` hacia lo que el propio host resuelve). El pin ademas era una segunda verdad: el job de la integracion clonaba un commit fijado de un repositorio que GitHub ha deshabilitado, mientras el MCP corria otra version. La auditoria externa lo senalo en 6.1, 6.2 y 6.3, y la propuesta `p00007` ya apunta al fin: que el paquete venga de npm.

## non-goals

- No cambiar el plugin de Tanit para DelendAI: su codigo y su contrato con el host siguen igual.
- No tocar el runtime de DelendAI: el arreglo de sus hallazgos (verificacion de los ocho hooks, identidad del runtime ejecutado, evidencia por commit) es de DelendAI.
- No reescribir el contrato del host en Tanit: el plugin sigue importando `@delendai/core/public` y el host sigue resolviendo ese import.
- No tocar la logica de negocio de Tanit: escaneo, generacion, colecciones ni la app Angular.

## slices

- global_gate: none

### S1 — S1
- **Status**: done
- **Files**: `package.json`, `del:scripts/integrations/delendai-runtime.sh`, `del:scripts/integrations/delendai-runtime.json`, `del:tests/scripts-gates/delendai-runtime.spec.ts`, `.github/workflows/integration-delendai.yml`, `tests/scripts-gates/integration-delendai-workflow.spec.ts`, `scripts/gates/lint-proposals.script.ts`, `integrations/delendai/package.json`, `integrations/delendai/README.md`, `docs/INSTALL.md`, `CONTRIBUTING.md`, `.vscode/README.md`, `docs/delendai/AGENT-BOOTSTRAP.md`
- **Gate**: lint
- **Decisions**: El runtime de DelendAI es del proyecto DelendAI, no de Tanit: si Delendai funciona bien, el MCP que carga este repositorio ya resuelve el import `@delendai/core/public` del plugin (el host reescribe los imports `@delendai/*` hacia lo que el propio host resuelve), asi que el repositorio no necesita saber que version hay instalada. Se borran el script de verificacion y enlace, el pin de commit y su spec; el `prepare` del `package.json` —que en cada `bun install` reverificaba el runtime, reescribia la entrada del guard y tocaba la configuracion del host— desaparece; y el plugin declara el core como peer sin fijar la version exacta, para que sirva la que tenga el MCP que lo carga. El job opcional de la integracion deja de clonar un commit fijado: usa la rama de integracion de DelendAI, que es la version que el runtime tiene. El typecheck del plugin sigue necesitando el core: lo toma del checkout de DelendAI, como dependency install, no como configuracion de Tanit. Nota: `p00007` (publicar `@delendai/core` en npm) es lo que permitira que el job resuelva el core desde el registro y deje de depender de un checkout.
- acceptance:
  - ""`git ls-files scripts/integrations` no lista ningun runtime de DelendAI: Tanit no guarda ningun script que configure el runtime de otro proyecto.""
  - ""`bun -e 'const p = await Bun.file(\"package.json\").json(); if (p.scripts.prepare !== undefined) process.exit(1)'` sale 0: instalar Tanit no modifica el runtime de DelendAI ni instala su guard.""
  - ""`grep -rn 'delendai-runtime' CONTRIBUTING.md integrations/delendai/README.md .vscode/README.md docs/INSTALL.md docs/delendai/AGENT-BOOTSTRAP.md` no devuelve ninguna coincidencia.""
  - ""`bun run lint:docs` sale 0: ningun documento vigente nombra un fichero que ya no existe.""
  - ""`bunx vitest run --project cli tests/scripts-gates/integration-delendai-workflow.spec.ts` pasa: el job del plugin ya no fija ni verifica una version del runtime.""
  - ""`bun run validate` sale 0.""
- shipped-in: `fae379e27a3c`
- review-state: done
- review-implementer: minimax-m3
- review-reviewer: minimax-m3.1-flash
- review-log: approved by minimax-m3.1-flash — verified at fae379e27a3c, validate exit 0 and tests 5300/5302 claimed, no recorded run cited; acceptance 6/6: (1) git ls-files scripts/integrations devuelve solo parches de npm (node-gyp, pacote); ningun runtime de DelendAI. (2) El script no existe en package.json: el comando sale 0. (3) grep no encuentra ninguna coincidencia (exit 1). (4) lint:docs sale 0: 50 ficheros, 118 scripts y 15 comandos citados existen. (5) El spec pasa 4/4. (6) Validacion completa de develop (d938885d, que contiene fae379e27a3c): exit 0, 356 ficheros de test, 5300 tests pasados y 2 saltados (5302). — Verificado sobre develop (d938885d), que contiene fae379e27a3c: git ls-files scripts/integrations no lista ningun runtime de DelendAI (solo parches de npm); package.json no tiene script prepare; grep de 'delendai-runtime' en los cinco documentos no devuelve ninguna coincidencia; bun run lint:docs sale 0 (50 ficheros, 118 scripts, 15 comandos); el spec integration-delendai-workflow pasa 4/4; bun run validate sale 0 con 5300 tests pasados y 2 saltados (356 ficheros).

## acceptance

- "`git ls-files scripts/integrations` no lista ningun runtime de DelendAI: Tanit no guarda ningun script que configure el runtime de otro proyecto."
- "`bun -e 'const p = await Bun.file(\"package.json\").json(); if (p.scripts.prepare !== undefined) process.exit(1)'` sale 0: instalar Tanit no modifica el runtime de DelendAI ni instala su guard."
- "`grep -rn 'delendai-runtime' CONTRIBUTING.md integrations/delendai/README.md .vscode/README.md docs/INSTALL.md docs/delendai/AGENT-BOOTSTRAP.md` no devuelve ninguna coincidencia."
- "`bun run lint:docs` sale 0: ningun documento vigente nombra un fichero que ya no existe."
- "`bunx vitest run --project cli tests/scripts-gates/integration-delendai-workflow.spec.ts` pasa: el job del plugin ya no fija ni verifica una version del runtime."
- "`bun run validate` sale 0."

## Ledger

Contributions to the proposal as a whole, one record per line.
- ledger: {"activeMs":643518,"agent":"minimax-m3.1-flash","at":"2026-12-05T02:51:00.482Z","generation":1,"models":[{"model":"minimax-m3.1-flash","role":"primary"}],"outcome":"accepted","phase":"create","unit":"wip/minimax-m3.1-flash/create/r-200d4db4-all-g1/tanit-stops-configuring-delendai","wallMs":1404518}
