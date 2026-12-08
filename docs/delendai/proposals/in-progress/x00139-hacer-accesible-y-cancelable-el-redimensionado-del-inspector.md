---
id: x00139
title: "Hacer accesible y cancelable el redimensionado del inspector"
kind: fix
status: in-progress
type: proposal
track: general
date: 2026-11-30
last-transition-id: e87a842e-7c5f-4aec-9f25-bc3df6a07f4b
last-correlation-id: e87a842e-7c5f-4aec-9f25-bc3df6a07f4b
last-transition-from: ready
last-transition-at: 2026-12-08T03:46:34.870Z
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
- **Status**: pending
- **Files**: `packages/app/src/app/features/endpoints/endpoint-detail.component.html`, `packages/app/src/app/features/endpoints/endpoint-detail.component.ts`, `packages/app/src/app/features/endpoints/endpoint-detail.component.scss`, `tests/app/endpoints.spec.ts`
- **Gate**: type
- acceptance:
  - "El control visible en una composición dividida expone nombre, orientación y rango accesibles, recibe foco y admite flechas y extremos con los mismos límites del arrastre."
  - "Liberar captura y estado al terminar, cancelar o perder captura. Ignorar punteros distintos del que inició el arrastre."
  - "La presentación apilada en móvil mantiene los detalles utilizables y el flujo de teclado omite un separador que no puede redimensionar. Comprobar el flujo en navegador y en pruebas."

## acceptance

- El control visible en una composición dividida expone nombre, orientación y rango accesibles, recibe foco y admite flechas y extremos con los mismos límites del arrastre.
- Liberar captura y estado al terminar, cancelar o perder captura. Ignorar punteros distintos del que inició el arrastre.
- La presentación apilada en móvil mantiene los detalles utilizables y el flujo de teclado omite un separador que no puede redimensionar. Comprobar el flujo en navegador y en pruebas.
