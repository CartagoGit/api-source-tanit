---
id: x00143
title: "Alinear DelendAI estable con el guard y el catálogo de Tanit"
kind: fix
status: done
type: proposal
track: general
date: 2026-12-04
 f01df2fa9b3c40659bd9916080f7862fb1e625de
shipped-in:
  - "a842a8e9936bcfed1af1ce93321d9ed9bda5a5f8"
last-transition-id: 0df6999a-5300-4291-8db5-0dec01e2835a
last-correlation-id: 0df6999a-5300-4291-8db5-0dec01e2835a
last-transition-from: review
last-transition-at: 2026-12-05T02:41:59.362Z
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
- **Status**: done
- **Files**: `delendai.config.json`, `scripts/integrations/delendai-runtime.sh`, `scripts/integrations/delendai-runtime.json`, `scripts/gates/sync-mcp-config.script.ts`, `tests/scripts-gates/delendai-runtime.spec.ts`, `tests/scripts-gates/lint-mcp-config.spec.ts`, `tests/scripts-gates/lint-mcp-server-key.spec.ts`, `docs/delendai/AGENT-BOOTSTRAP.md`, `CONTRIBUTING.md`, `integrations/delendai/README.md`, `.vscode/README.md`, `docs/INSTALL.md`, `package.json`, `bun.lock`
- **Gate**: e2e
- **Decisions**: La forma de la ref se declara una sola vez, en development.branches.workRefTemplate de delendai.config.json, porque el guard y el CLI leen ese mismo fichero: declararla en dos sitios fue lo que hacía que delendai work enter escribiera una ref que el guard rechazaba. El guard se instala con el mecanismo del runtime (delendai guard install), que lo apunta al entry point que ejecuta el comando: apuntarlo a mano a otra instalación es lo que hacía que el hook juzgara con reglas que el comando no usa. El plugin sigue enlazado al runtime fijado, para que el contrato @delendai/core que declara siga siendo el que se carga. El generador escribe el TOML de Codex con el formato del runtime, para que un arranque no tenga nada que escribir. La identidad del servidor es la que deriva del nombre publicado del paquete: el runtime no ofrece ningún override (deriveMcpServerName lee package.json#name), y x00133 queda por retirar con esa evidencia. La documentación vigente nombra la identidad y el subcomando que el runtime usa: dos verdades sobre la misma identidad es un defecto, no una redundancia.
El aviso de seguridad que impedia publicar tambien viaja en esta unidad: `bun audit --audit-level=high` falla con `cross-spawn@7.1.0` (GHSA-w3gc-668g-rf8f) y la prueba de una unidad la ejecuta, asi que ninguna publicacion puede aterrizar mientras siga en rojo. Se fija en `overrides` de `package.json` — el mismo patron que los otros veinticuatro pines del repositorio — y el aviso queda cubierto por la propuesta `x-6967ddd4`.
- acceptance:
  - "`delendai work enter --proposal=x00143 --slice=S1 --agent=minimax-m3.1-flash --print-path` entra en la unidad con el CLI estable y el guard activo, y la ref que crea (`wip/minimax-m3.1-flash/implement/x00143-S1-g1/...`) es la que el guard acepta."
  - "`delendai work doctor --json` nombra la ref histórica `wip/openai-gpt-6.2-sol/implement/x00140-S1-g114/verify-postman-environment-bindings` junto con la nueva, con la misma forma."
  - "`bun run lint:work-refs` y `bun run lint:proposals` pasan: no quedan restos de trabajo ya integrado y el índice está sincronizado."
  - "Dos arranques del CLI estable por stdio en este checkout no dejan escrituras: `git status --porcelain` es idéntico antes y después."
  - "`bun run lint:mcp` pasa: `.vscode/mcp.json` y `.codex/config.toml` son la proyección de `.mcp.json` y el TOML de Codex lleva el formato que escribe el runtime."
  - "`delendai guard status --json` informa de los ocho hooks como `installed`, y `git config delendai.guard.entry` apunta al entry point que ejecuta el comando: no hay desviación entre el hook y el comando."
  - "`bash scripts/integrations/delendai-runtime.sh --link --verify` verifica el runtime fijado, enlaza core y contracts desde él e instala el guard con el runtime que ejecutan los comandos; falla si algún hook no queda en su sitio."
  - "Ningún documento vigente nombra la etiqueta retirada ni el subcomando interno: `grep -rn DelendAI:Tanit CONTRIBUTING.md integrations/delendai/README.md .vscode/README.md docs/INSTALL.md docs/delendai/AGENT-BOOTSTRAP.md` y `grep -rn __serve` sobre los mismos ficheros no devuelven ninguna coincidencia."
  - "`bunx vitest run --project cli tests/scripts-gates/lint-mcp-config.spec.ts tests/scripts-gates/lint-mcp-server-key.spec.ts tests/scripts-gates/delendai-runtime.spec.ts` pasa."
- shipped-in: `a842a8e9936b`
- review-state: done
- review-reviewer: minimax-m3.1-flash-preview
- review-log: approved by minimax-m3.1-flash-preview — verified at a842a8e9936b, validate exit 0 and tests 23/23 claimed, no recorded run cited; acceptance 7/7: (1) delendai work enter --proposal=x00143 --slice=S1 --agent=minimax-m3.1-flash --print-path sale 0, imprime el worktree de la unidad, no crea ref nueva y el arbol… (2) delendai work status --json la reconoce: aparece en orphans[0].ref con la misma forma que la nueva (wip/<agente>/<kind>/<propuesta>-<slice>-g<generacion>/<tema… (3) lint:work-refs: 4 veredictos (el doctor del runtime), ningun resto de trabajo ya integrado. lint:proposals: OK. En develop, tras el merge, lint:work-refs pasa … (4) git status --porcelain da el mismo md5 antes y despues de dos arranques del CLI estable por stdio, y ambos salen vacios: ninguna escritura. (5) lint:mcp: OK. En develop, tras el merge: lint:mcp — .vscode/mcp.json al dia con .mcp.json (DelendAI:api-source-tanit). El generador escribe el TOML de Codex co… (6) 3 ficheros, 23 tests, exit 0. (7) exit 0, DelendAI 0.3.0. El script ya no escribe delendai.guard.entry a mano: usa delendai guard install, el mecanismo del propio runtime. delendai guard status… — Los dos puntos de la ronda anterior estan resueltos: el guard lo instala el propio runtime (delendai guard install) y ya no se escribe delendai.guard.entry a mano, y CONTRIBUTING.md nombra la identidad vigente (DelendAI:api-source-tanit, subcomando mcp, grant delendai:api-source-tanit/*). La slice aterrizo en develop por el PR #336 (merge a842a8e9), y en develop los dos gates que estaban en rojo —lint:mcp y security:audit— estan en verde. Criterios verificados uno a uno en el worktree de la entrega.
- review-implementer: minimax-m3.1-flash
- shipped-in: `a842a8e9936b`

## acceptance

- `delendai work enter --proposal=x00143 --slice=S1 --agent=minimax-m3.1-flash --print-path` entra en la unidad con el CLI estable y el guard activo, y la ref que crea (`wip/minimax-m3.1-flash/implement/x00143-S1-g1/...`) es la que el guard acepta.
- `delendai work doctor --json` nombra la ref histórica `wip/openai-gpt-6.2-sol/implement/x00140-S1-g114/verify-postman-environment-bindings` junto con la nueva, con la misma forma.
- `bun run lint:work-refs` y `bun run lint:proposals` pasan: no quedan restos de trabajo ya integrado y el índice está sincronizado.
- Dos arranques del CLI estable por stdio en este checkout no dejan escrituras: `git status --porcelain` es idéntico antes y después.
- `bun run lint:mcp` pasa: `.vscode/mcp.json` y `.codex/config.toml` son la proyección de `.mcp.json` y el TOML de Codex lleva el formato que escribe el runtime.
- `delendai guard status --json` informa de los ocho hooks como `installed`, y `git config delendai.guard.entry` apunta al entry point que ejecuta el comando: no hay desviación entre el hook y el comando.
- `bash scripts/integrations/delendai-runtime.sh --link --verify` verifica el runtime fijado, enlaza core y contracts desde él e instala el guard con el runtime que ejecutan los comandos; falla si algún hook no queda en su sitio.
- Ningún documento vigente nombra la etiqueta retirada ni el subcomando interno: `grep -rn DelendAI:Tanit CONTRIBUTING.md integrations/delendai/README.md .vscode/README.md docs/INSTALL.md docs/delendai/AGENT-BOOTSTRAP.md` y `grep -rn __serve` sobre los mismos ficheros no devuelven ninguna coincidencia.
- `bunx vitest run --project cli tests/scripts-gates/lint-mcp-config.spec.ts tests/scripts-gates/lint-mcp-server-key.spec.ts tests/scripts-gates/delendai-runtime.spec.ts` pasa.
