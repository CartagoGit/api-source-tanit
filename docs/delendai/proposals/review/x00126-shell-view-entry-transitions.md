---
id: x00126
title: "Shell view entry transitions"
kind: fix
status: review
type: proposal
track: beta
date: 2026-11-21
last-transition-id: 3b678da8-ab29-4fcb-9436-4cd18a259d5f
last-correlation-id: 3b678da8-ab29-4fcb-9436-4cd18a259d5f
last-transition-from: in-progress
last-transition-at: 2026-11-21T04:59:28.700Z
shipped-in:
  - "81a8798badd9"
---

# x00126 — Shell view entry transitions

## goal

Add gentle reduced-motion-safe entry transitions to the shell view hosts as they mount.

## why

Main shell view changes currently swap abruptly despite the existing opacity-only motion utility.

## non-goals

- No route logic changes
- No exit animations
- No wrappers or dependencies

## slices

- global_gate: lint

### S1 — Animate mounted shell view hosts
- **Status**: done
- **Files**: `packages/app/src/app/shell/app-shell.component.html`, `docs/delendai/AGENT-BOOTSTRAP.md`
- **Gate**: type
- acceptance:
  - "Home, settings, and switch branch hosts use motion-fade on mount."
  - "Existing route logic, alerts, semantics, and reduced-motion behavior remain unchanged."
- shipped-in: `153084e16c91`
- review-state: done
- review-implementer: openai-gpt-5.6-luna
- review-reviewer: minimax-m3.1-flash
- review-log: approved by minimax-m3.1-flash — verified at 81a8798badd9, validate exit 0 and tests 743/743 claimed, no recorded run cited; acceptance 2/2: (1) El diff de app-shell.component.html anade animate.enter="motion-fade" a tanit-home, tanit-settings y a los once casos del switch de vistas (endpoints, exports,… (2) El diff solo anade el atributo animate.enter: la estructura de los casos del switch, los manejadores y los atributos se conservan; en tanit-home el manejador (… — Revisado el commit 81a8798badd9 (merge del PR #219). Los dos criterios se cumplen en el codigo medido: el atributo animate.enter="motion-fade" se aplica a home, a settings y a las once vistas del switch, y la clase motion-fade solo anima cuando no hay preferencia de movimiento reducido. El diff no toca la logica de ruta ni los atributos: solo anade el atributo de animacion. Pruebas: suite de la app 21 ficheros y 156 tests en verde, gate e2e 34 ficheros y 587 tests en verde.

## acceptance

- Home, settings, and switch branch hosts use motion-fade on mount.
- Existing route logic, alerts, semantics, and reduced-motion behavior remain unchanged.
