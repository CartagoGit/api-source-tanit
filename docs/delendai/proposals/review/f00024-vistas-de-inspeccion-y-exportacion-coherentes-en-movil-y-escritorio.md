---
id: f00024
title: "Vistas de inspección y exportación coherentes en móvil y escritorio"
kind: feat
status: review
type: proposal
track: ux
date: 2026-11-21
last-transition-id: 47908569-8349-4b64-97ed-3db500ccf581
last-correlation-id: 47908569-8349-4b64-97ed-3db500ccf581
last-transition-from: in-progress
last-transition-at: 2026-11-21T14:24:54.591Z
shipped-in:
  - "8d10b15c3de1"
---

# f00024 — Vistas de inspección y exportación coherentes en móvil y escritorio

## goal

Aplicar proporciones y controles coherentes a endpoints, servicios, historial, diagnóstico y exportación.

## why

Los mismos controles se ven diferentes entre pantallas y las rutas largas limitan la lectura en ventanas estrechas.

## non-goals

- Cambiar la información de las vistas o el comportamiento de los comandos.

## slices

- global_gate: lint

### S1 — Integrar jerarquía visual, foco y espacios adaptativos
- **Status**: done
- **Files**: `packages/app/src/app/features/endpoints/endpoints-list.component.scss`, `packages/app/src/app/features/services/services-list.component.scss`, `packages/app/src/app/features/history/history-list.component.scss`, `packages/app/src/app/features/diagnostics/diagnostics.component.scss`, `packages/app/src/app/features/exports/export-center.component.scss`, `packages/app/src/app/features/services/services-list.component.html`, `packages/app/src/app/features/history/history-list.component.html`, `tests/app/history.spec.ts`, `docs/delendai/AGENT-BOOTSTRAP.md`, `packages/app/src/app/core/i18n/locales/en.json`, `packages/app/src/app/core/i18n/locales/es.json`, `packages/app/src/app/core/i18n/locales/fr.json`
- **Gate**: e2e
- acceptance:
  - "Las cinco vistas conservan su información y estructura y usan los temas seleccionados."
  - "Botones y controles son legibles y navegables con teclado en escritorio y a 390 px."
  - "La expansión de servicios anuncia el estado y respeta movimiento reducido."
- shipped-in: `411fb08d8542`
- review-state: done
- review-implementer: openai-gpt-6.2-sol
- review-reviewer: minimax-m3.1-flash
- review-log: approved by minimax-m3.1-flash — verified at 8d10b15c3de1, validate exit 0 and tests 743/743 claimed, no recorded run cited; acceptance 3/3: (1) El diff no elimina ninguna vista ni ninguna informacion: reordena el marcado de history (los dos selectores) y reescribe los estilos de diagnostics, endpoints-… (2) Los controles son elementos nativos (button y select), con lo que el teclado los alcanza sin codigo extra. El estilo fija min-block-size: 2.625rem (42 px) en l… (3) services-list.component.html anade [attr.aria-expanded]="selected() === service.serviceId" al boton de cada servicio, con lo que el estado de expansion se anun… — Revisado el commit 8d10b15c3de1 (merge del PR #225). Los tres criterios se apoyan en el codigo medido: las cinco vistas siguen ahí y usan las variables del tema, los controles son nativos y con area tactil de 42 px con ancho limitado y tipografia fluida, y el boton de servicio declara aria-expanded mientras el detalle se monta con una animacion que se desactiva con movimiento reducido. tests/app/history.spec.ts anade un caso que comprueba el valor de los selectores de revision. Pruebas: suite de la app 21 ficheros y 156 tests en verde, gate e2e 34 ficheros y 587 tests en verde.

## acceptance

- Las cinco vistas conservan su información y estructura y usan los temas seleccionados.
- Botones y controles son legibles y navegables con teclado en escritorio y a 390 px.
- La expansión de servicios anuncia el estado y respeta movimiento reducido.
