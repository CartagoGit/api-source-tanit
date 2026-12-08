---
id: x00139
title: "Hacer accesible y cancelable el redimensionado del inspector"
kind: fix
status: review
type: proposal
track: general
date: 2026-11-30
last-transition-id: f1e80f8d-92e5-4b11-9088-ff54ebc39c51
last-correlation-id: f1e80f8d-92e5-4b11-9088-ff54ebc39c51
last-transition-from: in-progress
last-transition-at: 2026-12-08T06:40:37.247Z
---

# x00139 — Hacer accesible y cancelable el redimensionado del inspector

## goal

Permitir ajustar el ancho del inspector de endpoints con teclado o puntero y terminar de forma segura una interacción cancelada.

## why

El separador es un div sin foco con un manejador de pointerdown. Las flechas no pueden operarlo y el estado de arrastre solo se libera con pointerup, aunque el sistema también puede cancelar o perder la captura.

## non-goals

- Cambiar el contenido de las pestañas o persistir el ancho en esta corrección.

## slices

- global_gate: type

### S1 — Aplicar semántica y ciclo de vida al separador
- **Status**: review
- **Files**: `packages/app/src/app/features/endpoints/endpoint-detail.component.html`, `packages/app/src/app/features/endpoints/endpoint-detail.component.ts`, `packages/app/src/app/features/endpoints/endpoint-detail.component.scss`, `tests/app/endpoints.spec.ts`
- **Gate**: type
- acceptance:
  - "El control visible en una composición dividida expone nombre, orientación y rango accesibles, recibe foco y admite flechas y extremos con los mismos límites del arrastre."
  - "Liberar captura y estado al terminar, cancelar o perder captura. Ignorar punteros distintos del que inició el arrastre."
  - "La presentación apilada en móvil mantiene los detalles utilizables y el flujo de teclado omite un separador que no puede redimensionar. Comprobar el flujo en navegador y en pruebas."
- ledger: {"activeMs":0,"agent":"minimax-m3","at":"2026-12-08T06:40:34.312Z","generation":1,"models":[{"model":"minimax-m3","role":"primary"}],"outcome":"accepted","phase":"implement","unit":"wip/minimax-m3/implement/x00139-S1-g1/accessible-resize","wallMs":12759312}
- shipped-in: `22316787e1cd`
- review-state: in_review
- review-implementer: minimax-m3

## acceptance

- El control visible en una composición dividida expone nombre, orientación y rango accesibles, recibe foco y admite flechas y extremos con los mismos límites del arrastre.
- Liberar captura y estado al terminar, cancelar o perder captura. Ignorar punteros distintos del que inició el arrastre.
- La presentación apilada en móvil mantiene los detalles utilizables y el flujo de teclado omite un separador que no puede redimensionar. Comprobar el flujo en navegador y en pruebas.
