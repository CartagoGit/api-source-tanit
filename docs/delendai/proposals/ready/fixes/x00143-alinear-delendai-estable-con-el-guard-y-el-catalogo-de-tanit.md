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

## acceptance

- `delendai work enter --proposal=x00143 --slice=S1 --agent=minimax-m3.1-flash --print-path` entra en la unidad con el CLI estable y el guard activo, y la ref que crea (`wip/minimax-m3.1-flash/implement/x00143-S1-g1/...`) es la que el guard acepta.
- `delendai work status --json` reconoce la ref histórica `wip/openai-gpt-6.2-sol/implement/x00140-S1-g114/verify-postman-environment-bindings` y la nueva con la misma forma.
- `bun run lint:work-refs` y `bun run lint:proposals` pasan: no quedan restos de trabajo ya integrado y el índice está sincronizado.
- Dos arranques del CLI estable por stdio en este checkout no dejan escrituras: `git status --porcelain` es idéntico antes y después.
- `bun run lint:mcp` pasa: `.vscode/mcp.json` y `.codex/config.toml` son la proyección de `.mcp.json` y el TOML de Codex lleva el formato que escribe el runtime.
- `bunx vitest run --project cli tests/scripts-gates/lint-mcp-config.spec.ts tests/scripts-gates/lint-mcp-server-key.spec.ts tests/scripts-gates/delendai-runtime.spec.ts` pasa.
- `bash scripts/integrations/delendai-runtime.sh --link --verify` verifica el runtime fijado, enlaza core y contracts desde él y deja el guard apuntando al runtime que ejecutan los comandos.
