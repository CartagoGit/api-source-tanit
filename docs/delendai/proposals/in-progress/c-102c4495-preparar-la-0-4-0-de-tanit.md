---
id: c-102c4495
title: "Preparar la 0.4.0 de Tanit"
kind: chore
status: in-progress
type: proposal
track: general
date: 2026-12-07
delendai-version: 0.4.7
createdAt: 2026-12-07T23:17:18.593Z
last-transition-id: 1398bf86-5025-4d32-b1bb-d704ac67f17f
last-correlation-id: 1398bf86-5025-4d32-b1bb-d704ac67f17f
last-transition-from: ready
last-transition-at: 2026-12-07T23:20:48.034Z
---

# c-102c4495 — Preparar la 0.4.0 de Tanit

## goal

Preparar la version 0.4.0 de Tanit: version coherente en los cuatro sitios que la guardan, notas de publicacion escritas y la promocion a main lista para que el tag cree la release.

## why

La version que sigue a 0.3.0-alpha.1 (2026-11-21). Desde entonces han entrado 734 commits en develop: el consumo del frontend (tres comandos client-usage, client-candidates y client-links, y dos pantallas en la app), el exportador OpenAPI con x-tanit-consumers y con los esquemas 3.1 ya no descartados, el historial de revisiones en disco, y el cierre de la deuda de dependencias (cross-spawn 7.1.2, tar 8.1.2, ws 8.23.0). La promocion a main arrastra 706 commits y es la que arregla de paso el workflow que el bot de auto-aprobacion ejecuta de verdad, que en main seguia sin el guard que captura el refusal 'is in unstable status'.

## non-goals

- No publicar en npm ni subir los binarios sin autorizacion explicita del dueno.
- No tocar el metodo de merge ni la politica de proteccion de ramas.
- No certificar los instaladores de escritorio ni cambiar las reglas de firma.

## slices

- global_gate: none

### S1 — S1
- **Status**: pending
- **Files**: `package.json`, `packages/desktop/tauri.conf.json`, `packages/desktop/Cargo.toml`, `packages/contracts/constants/cli/cli-version.constant.ts`, `CHANGELOG.md`, `docs/RELEASE.md`, `new:tests/scripts-gates/release-version.spec.ts`
- **Gate**: lint
- **Decisions**: La version es 0.4.0 y no 0.3.0: 0.3.0-alpha.1 era una alfa de la linea 0.3.0 y nunca se publico como tal, y desde entonces el producto cambio su superficie publica —tres comandos del CLI, el exportador OpenAPI con x-tanit-consumers, el historial de revisiones en disco—, lo que yampdf llama breaking y, antes de 1.0, se publica como minor. Un paquete, una version: no hay versiones por componente porque solo hay un artefacto publicado (el paquete npm) y las demas piezas (la app de escritorio, el plugin MCP) son privadas o se publican con la release de GitHub.
- acceptance:
  - "tests/scripts-gates/release-version.spec.ts: la version 0.4.0 es coherente entre el paquete, el CLI, Tauri y el manifiesto de Rust, y el gate sale con codigo 0."
  - "tests/scripts-gates/release-version.spec.ts: el changelog tiene una seccion para 0.4.0 y las notas de la release las encuentra el extractor."
  - "tests/scripts-gates/release-version.spec.ts: el gate falla si una de las cuatro copias de la version se queda atras."

## acceptance

- tests/scripts-gates/release-version.spec.ts: la version 0.4.0 es coherente entre el paquete, el CLI, Tauri y el manifiesto de Rust, y el gate sale con codigo 0.
- tests/scripts-gates/release-version.spec.ts: el changelog tiene una seccion para 0.4.0 y las notas de la release las encuentra el extractor.
- tests/scripts-gates/release-version.spec.ts: el gate falla si una de las cuatro copias de la version se queda atras.

## Ledger

Contributions to the proposal as a whole, one record per line.
- ledger: {"agent":"minimax-m3.1-flash","at":"2026-12-07T23:17:22.639Z","generation":1,"models":[{"model":"minimax-m3.1-flash","role":"primary"}],"phase":"create","unit":"wip/minimax-m3.1-flash/create/c-102c4495-all-g1/release-0-4-0"}
