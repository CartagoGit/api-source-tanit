---
id: x00136
title: "Conservar la identidad de los servicios entre Windows y WSL"
kind: fix
status: review
type: proposal
track: general
date: 2026-11-30
last-transition-id: ff4848b1-da6e-4913-a56c-cf3cc29d9a02
last-correlation-id: ff4848b1-da6e-4913-a56c-cf3cc29d9a02
last-transition-from: in-progress
last-transition-at: 2026-11-30T15:11:09.825Z
shipped-in:
  - "a9b042a0205f271bfe66b1a8d9685621766153c9"
---

# x00136 — Conservar la identidad de los servicios entre Windows y WSL

## goal

Derivar cada identidad de servicio de su posición dentro del proyecto. El mismo checkout conserva sus identificadores al abrirlo desde Windows, WSL o una ruta local distinta, y CLI, API, MCP y la app consumen esos mismos valores.

## why

La prueba real de jQuery con la misma API OpenAPI alojada en la unidad C obtuvo dos correlaciones correctas y una desconocida tanto desde el ejecutable Windows como desde WSL. Sus JSON difirieron solo en serviceId: el mismo backend se identificó como openapi_C_... y openapi_mnt_c_.... deriveServiceId sanea la ruta absoluta para el fallback y esa ruta pasa a datos que se guardan y se usan para seleccionar servicios.

## non-goals

- Preservar los IDs declarados por el usuario y las reglas de correlación de método, ruta y host.
- Conservar la separación explícita entre proyectos backend en las comparaciones con varios repositorios.

## slices

- global_gate: type

### S1 — Derivar una identidad portable y conservar las selecciones existentes
- **Status**: done
- **Files**: `packages/core/discovery/group-by-service.helper.ts`, `packages/core/discovery/to-service-graph.helper.ts`, `packages/core/discovery/generation.pipeline.ts`, `packages/core/discovery/accumulate-routes-by-service.helper.ts`, `tests/core/group-by-service.spec.ts`, `tests/core/to-service-graph.spec.ts`, `tests/e2e/client-usage.test.ts`, `docs/CLIENT-COVERAGE.md`, `packages/core/discovery/client-usage.service.ts`, `tests/application-api/client-usage.spec.ts`
- **Gate**: type
- acceptance:
  - "La resolución y agrupación de servicios comparten una identidad derivada del proyecto y de la ruta relativa del servicio. Los servicios distintos siguen separados con nombres similares, y un servicio híbrido conserva su identidad unificada."
  - "Las selecciones persistidas con IDs anteriores se resuelven de forma compatible cuando identifican un servicio inequívoco. Las selecciones ambiguas conservan un diagnóstico explícito."
  - "Comparar el JSON completo de la misma API en un volumen compartido por Windows y WSL, incluido serviceId. Confirmar paridad de CLI, API y MCP y mantener tests de agrupación de monorepo y exportación."
- shipped-in: `94c63db4eda9`
- review-state: done
- review-implementer: openai-gpt-6.2-sol
- review-reviewer: openai-gpt-5.6-luna
- review-log: approved by openai-gpt-5.6-luna — verified at a9b042a0205f, validate exit 0 and tests 130/130 claimed, no recorded run cited; acceptance 3/3: (1) /tmp/tanit30-x00136-wide-focused.log and /tmp/tanit30-x00136-wire.json (2) /tmp/tanit30-x00136-fix-proof.json and /tmp/tanit30-x00136-wide-focused.log (3) /tmp/tanit30-x00136-final-win.json, /tmp/tanit30-x00136-final-wsl.json, and /tmp/tanit30-x00136-wire.json — Independent exact-head review: source a9b042a0205f271bfe66b1a8d9685621766153c9 integrated in a788a67d44284b83bb678c64dcd3864f82561e03; CI 46447455374 SUCCESS; complete Windows/WSL and CLI/API/MCP parity; 130 focused tests; lint/type/coverage/desktop CI green; legacy compatibility; no material issue.

## acceptance

- La resolución y agrupación de servicios comparten una identidad derivada del proyecto y de la ruta relativa del servicio. Los servicios distintos siguen separados con nombres similares, y un servicio híbrido conserva su identidad unificada.
- Las selecciones persistidas con IDs anteriores se resuelven de forma compatible cuando identifican un servicio inequívoco. Las selecciones ambiguas conservan un diagnóstico explícito.
- Comparar el JSON completo de la misma API en un volumen compartido por Windows y WSL, incluido serviceId. Confirmar paridad de CLI, API y MCP y mantener tests de agrupación de monorepo y exportación.
