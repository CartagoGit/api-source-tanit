---
id: x00133
title: "Conservar DelendAI:Tanit al arrancar con el CLI estable global"
kind: fix
status: retired
type: proposal
track: general
date: 2026-11-30
last-transition-id: ccb248c1-170b-4bd3-9eff-e74b275d82ec
last-correlation-id: ccb248c1-170b-4bd3-9eff-e74b275d82ec
last-transition-from: blocked
last-transition-at: 2026-12-04T22:41:55.159Z
---

# x00133 — Conservar DelendAI:Tanit al arrancar con el CLI estable global

## goal

Arrancar Codex, VS Code y los demás hosts con el DelendAI global estable. Dos arranques consecutivos conservan DelendAI:Tanit, los grants que genera Tanit y un checkout limpio.

## why

El arranque real de DelendAI estable 0.4.2 por stdio en un worktree limpio (a00021/S24, 7441d190f82d) renombró las tres entradas MCP a DelendAI:api-source-tanit, reescribió sus grants y generó un agente de entrada. El reparador deriva el nombre exclusivamente de package.json; el cambio upstream f00831 también migra __serve al subcomando público mcp. Se reprodujo con CLI/API/MCP en paridad; la configuración solo quedó limpia tras restaurar las escrituras del arranque de prueba. La resolución depende de que upstream respete la identidad explícita de registro del proyecto en su canal estable.

## non-goals

- Conservar el nombre publicado del paquete y la independencia de los binarios, el CLI y la web de Tanit respecto a DelendAI.
- Compartir el CLI global estable entre proyectos sin fijar la versión en los clientes MCP ni modificar instalaciones globales para Tanit.

## slices

- global_gate: lint

### S1 — Alinear la configuración canónica con el arranque estable que respeta la identidad del proyecto
- **Status**: pending
- **Files**: `.mcp.json`, `.vscode/mcp.json`, `.codex/config.toml`, `delendai.config.json`, `docs/delendai/AGENT-BOOTSTRAP.md`
- **Gate**: lint
- acceptance:
  - "La versión estable global de DelendAI ofrece un mecanismo soportado para preservar la identidad explícita DelendAI:Tanit conservando el nombre del paquete api-source-tanit. Adoptar el mecanismo upstream con la configuración del proyecto y reconciliar el subcomando público con el generador existente."
  - "Los tres hosts y las referencias de agentes conservan sus nombres y permisos tras dos arranques consecutivos del CLI estable por stdio en un worktree limpio. Comprobar initialize y una herramienta real, igualdad de los archivos de host y agentes y ausencia de cambios de git."
  - "bun run mcp:sync y bun run lint:mcp-server-key validan la fuente canónica y sus proyecciones. La validación ordinaria de Tanit sigue siendo independiente del runtime opcional."

## acceptance

- La versión estable global de DelendAI ofrece un mecanismo soportado para preservar la identidad explícita DelendAI:Tanit conservando el nombre del paquete api-source-tanit. Adoptar el mecanismo upstream con la configuración del proyecto y reconciliar el subcomando público con el generador existente.
- Los tres hosts y las referencias de agentes conservan sus nombres y permisos tras dos arranques consecutivos del CLI estable por stdio en un worktree limpio. Comprobar initialize y una herramienta real, igualdad de los archivos de host y agentes y ausencia de cambios de git.
- bun run mcp:sync y bun run lint:mcp-server-key validan la fuente canónica y sus proyecciones. La validación ordinaria de Tanit sigue siendo independiente del runtime opcional.
