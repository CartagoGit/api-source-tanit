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
shipped-in:
  - "cc1594023db5220ab2f9236eebba77ad27d60796"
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
- **Status**: done
- **Files**: `packages/app/src/app/shell/sidebar.component.scss`, `packages/app/src/styles/workflow.scss`, `packages/app/src/app/features/endpoints/endpoint-detail.component.scss`, `packages/app/src/app/features/endpoints/endpoint-detail.component.html`, `packages/app/src/app/features/endpoints/endpoint-detail.component.ts`, `tests/app/endpoints.spec.ts`
- **Gate**: type
- acceptance:
  - "La navegación activa usa una superficie y un contorno completos. Las pestañas activas y los avisos se distinguen sin una barra lateral de color."
  - "La navegación por teclado mantiene foco visible y las pestañas exponen tablist, tab y tabpanel, con flechas, Inicio y Fin verificados."
  - "Verificar estados en escritorio y móvil, temas claro y oscuro y preferencia de movimiento reducido. Ejecutar validación de Angular y comprobar una sesión de navegador."
- shipped-in: `0aed4d83bac2`
- review-state: done
- review-implementer: openai-gpt-6.2-sol
- review-reviewer: openai-gpt-5.6-luna
- review-log: approved by openai-gpt-5.6-luna — verified at cc1594023db5, validate exit 0 and tests 150/150 claimed, no recorded run cited; acceptance 3/3: (1) /tmp/tanit31-controls-browser.json and /tmp/tanit31-controls-desktop.png, /tmp/tanit31-controls-mobile.png (2) /tmp/tanit31-controls-app.log (150 tests) and /tmp/tanit31-controls-browser.json (3) /tmp/tanit31-controls-proof.json, /tmp/tanit31-controls-build.log, and /tmp/tanit31-controls-browser.json — Prueba local exacta en cc1594023db5220ab2f9236eebba77ad27d60796; 150 tests Angular, AOT build, Chrome real a 390px y desktop, temas claro/oscuro, reduced motion y teclado verificados; sin hallazgos materiales.

## acceptance

- La navegación activa usa una superficie y un contorno completos. Las pestañas activas y los avisos se distinguen sin una barra lateral de color.
- La navegación por teclado mantiene foco visible y las pestañas exponen tablist, tab y tabpanel, con flechas, Inicio y Fin verificados.
- Verificar estados en escritorio y móvil, temas claro y oscuro y preferencia de movimiento reducido. Ejecutar validación de Angular y comprobar una sesión de navegador.
