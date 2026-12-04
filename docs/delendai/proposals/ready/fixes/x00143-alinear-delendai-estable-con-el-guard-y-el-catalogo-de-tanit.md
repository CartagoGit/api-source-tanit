---
id: x00143
title: "Alinear DelendAI estable con el guard y el catálogo de Tanit"
kind: fix
status: ready
type: proposal
track: general
date: 2026-12-04
---

# x00143 — Alinear DelendAI estable con el guard y el catálogo de Tanit

## goal

Crear, revisar y publicar unidades de Tanit con el mismo DelendAI estable que usan los hosts, manteniendo las verificaciones de Git y el historial de las propuestas.

## why

El MCP estable se conecta, pero work enter y work publish generan refs con orden y generación diferentes al formato que el guard fijado por el proyecto acepta. El autor estable asigna IDs opacos, mientras el lint y el índice de Tanit esperan IDs numéricos. El CLI fijado por el proyecto permite recuperar las unidades existentes. Este problema es independiente de la identidad MCP registrada en x00133.

## non-goals

- Cambiar las comprobaciones obligatorias, modificar el commit local de configuración MCP del usuario o migrar destructivamente ramas, IDs o propuestas existentes.

## slices

- global_gate: e2e

### S1 — Unificar la configuración que el runtime estable y el guard leen
- **Status**: review
- **Files**: `delendai.config.json`, `scripts/integrations/delendai-runtime.sh`, `scripts/integrations/delendai-runtime.json`, `scripts/gates/sync-mcp-config.script.ts`, `tests/scripts-gates/delendai-runtime.spec.ts`, `tests/scripts-gates/lint-mcp-config.spec.ts`, `tests/scripts-gates/lint-mcp-server-key.spec.ts`, `docs/delendai/AGENT-BOOTSTRAP.md`, `.mcp.json`, `.vscode/mcp.json`, `.codex/config.toml`, `.codex/agents/delendai-orchestrator.md`, `.github/agents/delivery_verifier.agent.md`, `.github/agents/implementation_runner.agent.md`, `.github/agents/orchestrator.agent.md`, `.github/agents/proposal_guardian.agent.md`, `.github/agents/technical_investigator.agent.md`
- **Gate**: e2e
- **Decisions**: La forma de la ref se declara una sola vez, en `development.branches.workRefTemplate` de `delendai.config.json`, porque el guard y el CLI leen ese mismo fichero: declararla en dos sitios fue lo que hacía que `delendai work enter` escribiera una ref que el guard rechazaba. El guard pasa a apuntar al runtime que ejecutan los comandos (el canal estable) y el plugin sigue enlazado al runtime fijado, para que el contrato `@delendai/core` que declara siga siendo el que se carga. El generador escribe el TOML de Codex con el formato del runtime, para que un arranque no tenga nada que escribir. La identidad del servidor es la que deriva del nombre publicado del paquete: el runtime no ofrece ningún override (`deriveMcpServerName` lee `package.json#name`), y `x00133` queda por retirar con esa evidencia.
- acceptance:
  - "`delendai work enter --proposal=x00143 --slice=S1 --agent=minimax-m3.1-flash --print-path` entra en la unidad con el CLI estable y el guard activo, y la ref que crea (`wip/minimax-m3.1-flash/implement/x00143-S1-g1/...`) es la que el guard acepta."
  - "`delendai work status --json` reconoce la ref histórica `wip/openai-gpt-6.2-sol/implement/x00140-S1-g114/verify-postman-environment-bindings` y la nueva con la misma forma."
  - "`bun run lint:work-refs` y `bun run lint:proposals` pasan: no quedan restos de trabajo ya integrado y el índice está sincronizado."
  - "Dos arranques del CLI estable por stdio en este checkout no dejan escrituras: `git status --porcelain` es idéntico antes y después."
  - "`bun run lint:mcp` pasa: `.vscode/mcp.json` y `.codex/config.toml` son la proyección de `.mcp.json` y el TOML de Codex lleva el formato que escribe el runtime."
  - "`bunx vitest run --project cli tests/scripts-gates/lint-mcp-config.spec.ts tests/scripts-gates/lint-mcp-server-key.spec.ts tests/scripts-gates/delendai-runtime.spec.ts` pasa."
  - "`bash scripts/integrations/delendai-runtime.sh --link --verify` verifica el runtime fijado, enlaza core y contracts desde él y deja el guard apuntando al runtime que ejecutan los comandos."
- review-state: in_review
- review-implementer: minimax-m3.1-flash
- review-log: requested_changes by minimax-m3 — Solicito cambios. Dos puntos medibles, uno de ellos dentro del criterio de aceptación 7; el resto de la entrega queda verificado y no hay que repetirlo.
- review-log: resubmitted by minimax-m3 — resubmitted; answers the request above: Entrega reenviada (commit 26650032dc7089e054d848a4d70402065d1eadeb) tras las correcciones de la ronda anterior: la unidad de revision recoge de nuevo x00143 S1 para el veredicto de esta ronda.

## 1) El guard no queda apuntando al runtime que ejecutan los comandos (criterio 7)

Dónde: `scripts/integrations/delendai-runtime.sh`, bloque "The guard and the commands: one installation":

    dev_cli="$dev_dir/packages/cli/src/index.ts"
    git -C "$project_dir" config delendai.guard.entry "$dev_cli"

El script fija la entrada del guard en `<canal>/packages/cli/src/index.ts`, pero el comando `delendai` de esta máquina ejecuta `<canal>/packages/cli/dist/index.js` (el shim `~/.bun/bin/delendai` cae en `FALLBACK=$HOME/.local/share/delendai/stable` y hace `exec bun "$FALLBACK/packages/cli/dist/index.js"`). El runtime lo detecta y lo marca como estado a reparar.

Reproducir (desde el worktree de la entrega):

    bash scripts/integrations/delendai-runtime.sh --link --verify   # exit 0
    delendai guard status                                          # exit 4

Salida de `delendai guard status`:

    the guard hooks run /home/cartago/.local/share/delendai/stable/packages/cli/src/index.ts,
    but this is /home/cartago/.local/share/delendai/0.4.4/packages/cli/dist/index.js;
    run `delendai guard install` from this install to repoint them
    reference-transaction: absent — its guard block predates the shared-checkout rule;
    run `delendai migrate run` or `delendai guard install` to renew it

La segunda línea es además lo que el arranque del runtime escribe en stderr, así que el checkout ve el aviso en cada boot. El bloque instalado (28 oct) sólo juzga la creación de refs, no el movimiento de la rama que sujeta el worktree principal: una fusión ahí pasa sin juzgar.

Aislado (repo limpio de prueba, sin tocar este checkout): con `delendai.guard.entry` = `.../stable/packages/cli/src/index.ts` se reproduce el skew y `guard status` sale 4; con el mecanismo que el propio runtime ofrece (`delendai guard install`, que acepta `--runner`/`--entry`), el registro queda en `.../0.4.4/packages/cli/dist/index.js` —la entrada que ejecuta el comando—, los ocho hooks pasan a `installed` y `delendai guard status` sale 0.

Qué tiene que cumplirse: después de `bash scripts/integrations/delendai-runtime.sh --link --verify`, `delendai guard status` debe salir 0, sin skew y con `reference-transaction: installed`.

## 2) `CONTRIBUTING.md` contradice la configuración entregada

Dónde: `CONTRIBUTING.md` §"El nombre del servidor: `DelendAI:Tanit`" (~líneas 277-296) y §"Permisos efectivos" (~384).

Tres afirmaciones que han dejado de ser ciertas con esta entrega:
- "El servidor se registra con la clave **`DelendAI:Tanit`**" → ahora `DelendAI:api-source-tanit` (lo deriva el runtime de `package.json#name`).
- "Se usa `__serve --workspace=. --config=./delendai.config.json`" → ahora `mcp`.
- "Todos conceden acceso al servidor del proyecto con `delendai:tanit/*`" → ahora `delendai:api-source-tanit/*`.

La entrega sí actualizó la sección equivalente de `docs/delendai/AGENT-BOOTSTRAP.md` (§3.7), pero no esta: el proyecto queda declarando la identidad del servidor en dos sitios con valores distintos. Y el propio CONTRIBUTING.md advierte del peligro ("si renuevas la clave y no los grants, el agente sigue arrancando y lo único que pasa es que se queda sin tools MCP, sin que nada lo diga").

Qué tiene que cumplirse: `CONTRIBUTING.md` refleja la clave, el subcomando de arranque y la referencia de grants que fija la entrega.

## Observaciones (no bloquean, pero hay que resolverlas antes de integrar)

- El `develop` local del checkout compartido ya tiene `a3275746 chore(delendai): standardize MCP server identity and entrypoint`, y sus nueve ficheros son **byte-idénticos** a los de esta entrega (`.mcp.json`, `.vscode/mcp.json`, `.codex/config.toml`, `.codex/agents/delendai-orchestrator.md` y los cinco `.github/agents/*.agent.md`). La base de la unidad (75191c22) es anterior a ese commit: hay que rebasar y quitar el duplicado, o la integración choca en esos nueve ficheros. Ese commit tampoco está en `origin/develop` (el checkout compartido va 1 commit por delante: es lo que el doctor reporta como `integration-follows-forge`).
- El criterio 2 nombra `delendai work status --json`, que no imprime el nombre de la ref histórica: la reconoce (units.idle = 1, sin orphans ni stranded) y el nombre aparece en `delendai work doctor --json` ("1 idle: wip/openai-gpt-6.2-sol/implement/x00140-S1-g114/verify-postman-environment-bindings"). Conviene ajustar el criterio al comando que la nombra.
- `work prove` y `work publish` quedaron fuera de los criterios tras la enmienda 57b7d14e. El runtime construye también la ref de publicación con `branches.workRefTemplate` (`publication-target.service.ts`, `work-unit-publish.service.ts`), así que la corrección es estructural, pero no está demostrada.
- La Decisions dice que x00133 "queda por retirar"; sigue en `blocked/` sin referencia a x00143.

## Verificado y en regla (no repetir)

- e2e: `bunx vitest run --project e2e` → 33 ficheros / 579 tests, exit 0.
- cli: los tres specs de scripts-gates → 22 tests, exit 0.
- `lint:work-refs`, `lint:proposals`, `lint:mcp`, `lint:mcp-server-key` → exit 0 cada uno.
- `bun run validate` completo: typecheck 6/6, lint verde, cobertura 355 ficheros / 5249 tests (2 skipped), sqlite/transport/examples/bench/module-resolution verdes; falla **sólo** `[proof:audit]` por `cross-spawn@7.1.0` (GHSA-w3g3c-668g-rf8f, vía `@angular/cli > @modelcontextprotocol/sdk`). `bun.lock` es byte-idéntico al de la base (75191c22): el fallo es preexistente y no lo causa esta entrega.
- `delendai work enter --kind=implement --proposal=x00143 --slice=S1 --agent=minimax-m3.1-flash --topic=align-stable-delendai-workflow --print-path` → exit 0, sin ref nueva, árbol limpio.
- El guard discrimina: una ref bien formada se crea (exit 0) y tres mal formadas se rechazan (exit 128) quoting la plantilla declarada `heads/wip/${agent}/${kind}/${proposal}-${slice}-g${generation}/${topic}`. No quedó ninguna ref de prueba.
- Dos arranques por stdio: `git status --porcelain` idéntico (vacío) antes y después; el proceso sale 143 bajo SIGTERM, sin `ReferenceError` ni `Cannot find module`.
- La forma de la ref está declarada en un solo sitio (`delendai.config.json` → `development.branches.workRefTemplate`); `work status --json` la devuelve y el runtime la usa tanto para escribir como para leer: guard y CLI leen el mismo fichero.
- `scripts/integrations/delendai-runtime.sh --verify` y `--link --verify` → exit 0 ("DelendAI 0.3.0"); `core` y `contracts` quedan enlazados al runtime fijado (`~/.local/share/delendai/0.3.0/packages/...`), sin checkout hermano móvil en el worktree.
- TOML de Codex: el runtime escribe `JSON.stringify(args).replaceAll('","','", "')` → `["a", "b"]`; el generador ahora emite lo mismo.
- Sin dependencias tocadas (`package.json` y `bun.lock` intactos), sin secretos ni logs en el diff; `.codex/agents/delendai-orchestrator.md` es el redirector firmado que el runtime regenera (por eso va commiteado: evita la escritura al arrancar). Mensaje Conventional Commits (`chore(delendai): ...`).

## acceptance

- `delendai work enter --proposal=x00143 --slice=S1 --agent=minimax-m3.1-flash --print-path` entra en la unidad con el CLI estable y el guard activo, y la ref que crea (`wip/minimax-m3.1-flash/implement/x00143-S1-g1/...`) es la que el guard acepta.
- `delendai work status --json` reconoce la ref histórica `wip/openai-gpt-6.2-sol/implement/x00140-S1-g114/verify-postman-environment-bindings` y la nueva con la misma forma.
- `bun run lint:work-refs` y `bun run lint:proposals` pasan: no quedan restos de trabajo ya integrado y el índice está sincronizado.
- Dos arranques del CLI estable por stdio en este checkout no dejan escrituras: `git status --porcelain` es idéntico antes y después.
- `bun run lint:mcp` pasa: `.vscode/mcp.json` y `.codex/config.toml` son la proyección de `.mcp.json` y el TOML de Codex lleva el formato que escribe el runtime.
- `bunx vitest run --project cli tests/scripts-gates/lint-mcp-config.spec.ts tests/scripts-gates/lint-mcp-server-key.spec.ts tests/scripts-gates/delendai-runtime.spec.ts` pasa.
- `bash scripts/integrations/delendai-runtime.sh --link --verify` verifica el runtime fijado, enlaza core y contracts desde él y deja el guard apuntando al runtime que ejecutan los comandos.
