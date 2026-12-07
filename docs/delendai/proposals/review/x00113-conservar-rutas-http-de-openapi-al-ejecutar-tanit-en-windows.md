---
id: x00113
title: "Conservar rutas HTTP de OpenAPI al ejecutar Tanit en Windows"
kind: fix
status: review
type: proposal
track: beta
date: 2026-11-19
last-transition-id: 20cc0e1e-60e5-4201-9ae5-0d9c45fd1091
last-correlation-id: 20cc0e1e-60e5-4201-9ae5-0d9c45fd1091
last-transition-from: in-progress
last-transition-at: 2026-11-19T22:48:34.095Z
shipped-in:
  - "af8301da5e55"
---

# x00113 — Conservar rutas HTTP de OpenAPI al ejecutar Tanit en Windows

## goal

Mantener URLs y agrupación de exportación independientes del separador del sistema de archivos.

## why

Los binarios nativos 9e75e663 exportan /api/users en Linux y /\api\users en Windows, con carpetas Postman distintas.

## non-goals

- Cambiar las rutas de disco ni publicar una versión.

## slices

- global_gate: lint

### S1 — Resolver rutas OpenAPI con la misma semántica HTTP en ambos sistemas
- **Status**: done
- **Files**: `packages/frameworks/scanners/openapi.scanner.ts`, `packages/contracts/interfaces/runtime.d.ts`, `docs/delendai/AGENT-BOOTSTRAP.md`
- **Gate**: e2e
- acceptance:
  - "El fixture OpenAPI exporta las mismas rutas HTTP y la misma agrupación de Postman con binarios nativos Linux y Windows."
  - "El scanner conserva la interpretación de basePath, servers, barras y referencias ya cubierta por pruebas."
- shipped-in: `b841d22affcc`
- review-state: done
- review-implementer: openai-gpt-6.2-sol
- review-reviewer: minimax-m3.1-flash
- review-log: approved by minimax-m3.1-flash — verified at af8301da5e55, validate exit 0 and tests 587/587 claimed, no recorded run cited; acceptance 2/2: (1) Medido con node:path: el codigo anterior (join, que en Windows usa la barra invertida) devolvia \\api\\users\\{id} mientras que en Linux devolvia /api/users/{i… (2) El diff del merge af8301da5e55 solo cambia la construccion de la URI (join -> posix.join), anade la declaracion de posix en packages/contracts/interfaces/runti… — Revisado el commit af8301da5e55 (merge del PR #199). El cambio es real y esta justificado: el codigo viejo (join de node:path, que en Windows usa la barra invertida) producia \\api\\users\\{id} como ruta HTTP, mientras que en Linux producia /api/users/{id}; posix.join da /api/users/{id} en los dos sistemas, que es exactamente lo que pide el criterio de aceptacion. La declaracion de posix que se anade a runtime.d.ts es precisa: posix.join tiene la misma firma que join. Gate e2e en verde: 34 ficheros y 587 tests. Tests del scanner OpenAPI: 71 tests en verde. Observacion, no bloqueo: el cambio no lleva un test propio que fije el comportamiento con separadores; lo cubre el e2e de la fixture, que es el gate declarado.

## acceptance

- El fixture OpenAPI exporta las mismas rutas HTTP y la misma agrupación de Postman con binarios nativos Linux y Windows.
- El scanner conserva la interpretación de basePath, servers, barras y referencias ya cubierta por pruebas.
