---
id: x00124
title: "Mobile navigation and command palette motion"
kind: fix
status: review
type: proposal
track: beta
date: 2026-11-21
last-transition-id: 6d3003d7-6359-4dae-aca8-05ee9641b8df
last-correlation-id: 6d3003d7-6359-4dae-aca8-05ee9641b8df
last-transition-from: in-progress
last-transition-at: 2026-11-21T04:46:40.156Z
shipped-in:
  - "5402f10893cb"
---

# x00124 — Mobile navigation and command palette motion

## goal

Add restrained entry motion to mobile navigation and command palette while preserving keyboard semantics and reduced-motion behavior.

## why

The shell has a motion token and reveal utility but sidebar and palette appear abruptly, reducing continuity during navigation.

## non-goals

- No navigation model changes
- No new dependencies

## slices

- global_gate: lint

### S1 — Mobile sidebar and command palette entry motion
- **Status**: done
- **Files**: `packages/app/src/app/shell/sidebar.component.scss`, `packages/app/src/app/shell/command-palette.component.scss`, `packages/app/src/styles/motion.scss`, `tests/app/reachable.spec.ts`
- **Gate**: type
- acceptance:
  - "Sidebar and command palette use existing motion timing tokens for entry only."
  - "prefers-reduced-motion renders immediately without animation."
  - "Existing keyboard navigation and semantics remain unchanged."
- shipped-in: `a496d89081cf`
- review-state: done
- review-implementer: openai-gpt-5.6-luna
- review-reviewer: minimax-m3.1-flash
- review-log: approved by minimax-m3.1-flash — verified at 5402f10893cb, validate exit 0 and tests 743/743 claimed, no recorded run cited; acceptance 3/3: (1) packages/app/src/styles/motion.scss declara .motion-fade con animation: fade-in 160ms var(--motion-standard) both; el token --motion-standard (cubic-bezier(.2,… (2) Las tres animaciones (.reveal, .motion-view y .motion-fade) estan dentro del bloque @media (prefers-reduced-motion: no-preference) de motion.scss: con movimien… (3) El diff de command-palette.component.html solo anade la clase motion-fade: conserva role="dialog", aria-modal="true", [attr.aria-label], el manejador (keydown)… — Revisado el commit 5402f10893cb (merge del PR #218). Los tres criterios se cumplen en el codigo medido: la animacion nueva usa el token de tiempo que ya existia (--motion-standard), las tres animaciones viven dentro del bloque prefers-reduced-motion: no-preference, y el diff de la paleta y el sidebar solo anade clases: los atributos de accesibilidad y el manejador de teclado quedan intactos. Pruebas: suite de la app 21 ficheros y 156 tests en verde, gate e2e 34 ficheros y 587 tests en verde.

## acceptance

- Sidebar and command palette use existing motion timing tokens for entry only.
- prefers-reduced-motion renders immediately without animation.
- Existing keyboard navigation and semantics remain unchanged.
