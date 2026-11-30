---
id: x00137
title: "Dar estados claros a navegación, pestañas y avisos"
kind: fix
status: review
type: proposal
track: general
date: 2026-11-30
last-transition-id: aa49e83b-3835-489e-bade-0eaee0b65fca
last-correlation-id: aa49e83b-3835-489e-bade-0eaee0b65fca
last-transition-from: in-progress
last-transition-at: 2026-11-30T22:50:42.890Z
---

# x00137 — Dar estados claros a navegación, pestañas y avisos

## goal

Usar superficies y contornos completos para la selección, con estados distinguibles al pasar el puntero o navegar por teclado. Sustituir las barras verticales de acento en controles y avisos.

## why

La navegación comparte fondo entre hover y selección, y las pestañas de un endpoint tienen poca separación visual del resto de acciones. La interacción por teclado debe ser consistente y detectable.

## non-goals

- Cambiar la paleta de los temas, la estructura de navegación o las capacidades de análisis.

## slices

- global_gate: type

### S1 — Unificar estados de selección y acceso por teclado
- **Status**: review
- **Files**: `packages/app/src/app/shell/sidebar.component.scss`, `packages/app/src/styles/workflow.scss`, `packages/app/src/app/features/endpoints/endpoint-detail.component.scss`, `packages/app/src/app/features/endpoints/endpoint-detail.component.html`, `packages/app/src/app/features/endpoints/endpoint-detail.component.ts`, `tests/app/endpoints.spec.ts`
- **Gate**: type
- acceptance:
  - "La navegación activa usa una superficie y un contorno completos. Las pestañas activas y los avisos se distinguen sin una barra lateral de color."
  - "La navegación por teclado mantiene foco visible y las pestañas exponen tablist, tab y tabpanel, con flechas, Inicio y Fin verificados."
  - "Verificar estados en escritorio y móvil, temas claro y oscuro y preferencia de movimiento reducido. Ejecutar validación de Angular y comprobar una sesión de navegador."
- review-state: in_review
- review-implementer: openai-gpt-6.2-sol
- shipped-in: `0aed4d83bac2`

## acceptance

- La navegación activa usa una superficie y un contorno completos. Las pestañas activas y los avisos se distinguen sin una barra lateral de color.
- La navegación por teclado mantiene foco visible y las pestañas exponen tablist, tab y tabpanel, con flechas, Inicio y Fin verificados.
- Verificar estados en escritorio y móvil, temas claro y oscuro y preferencia de movimiento reducido. Ejecutar validación de Angular y comprobar una sesión de navegador.
