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

### S1 — Usar el mismo contrato para herramientas, guard e índice
- **Status**: pending
- **Files**: `delendai.config.json`, `scripts/integrations/delendai-runtime.sh`, `scripts/integrations/delendai-runtime.json`, `scripts/gates/lint-work-refs.script.ts`, `scripts/gates/lint-proposals.script.ts`, `scripts/gates/gen-index.script.ts`, `docs/delendai/AGENT-BOOTSTRAP.md`
- **Gate**: e2e
- acceptance:
  - "Los comandos `delendai work enter`, `delendai work prove` y `delendai work publish` de la misma instalación estable funcionan con el guard activo y con la configuración del proyecto. Probar una unidad nueva y la recuperación de una ref histórica, conservando el rechazo de refs mal formadas."
  - "Los comandos `bun run lint:work-refs` y `bun run lint:proposals` comprueban el catálogo y su índice con propuestas históricas y nuevas. Registrar la fuente común de configuración y verificar dos arranques reales sin escrituras imprevistas."

## acceptance

- Los comandos `delendai work enter`, `delendai work prove` y `delendai work publish` de la misma instalación estable funcionan con el guard activo y con la configuración del proyecto. Probar una unidad nueva y la recuperación de una ref histórica, conservando el rechazo de refs mal formadas.
- Los comandos `bun run lint:work-refs` y `bun run lint:proposals` comprueban el catálogo y su índice con propuestas históricas y nuevas. Registrar la fuente común de configuración y verificar dos arranques reales sin escrituras imprevistas.
