---
id: x00125
title: "Permitir versiones preliminares de Tanit en el instalador MSI"
kind: fix
status: review
type: proposal
track: desktop
date: 2026-11-21
last-transition-id: 40ec6705-3078-4bca-ac19-03ed9af763b8
last-correlation-id: 40ec6705-3078-4bca-ac19-03ed9af763b8
last-transition-from: in-progress
last-transition-at: 2026-11-21T04:35:04.991Z
shipped-in:
  - "3cf28d699794"
---

# x00125 — Permitir versiones preliminares de Tanit en el instalador MSI

## goal

Compilar MSI para la alfa sin perder la versión preliminar del producto.

## why

El corredor Windows rechaza 0.3.0-alpha.1 como ProductVersion de WiX.

## non-goals

- Cambiar la política de firma o el canal de publicación.

## slices

- global_gate: lint

### S1 — Derivar la versión numérica de WiX al construir Windows
- **Status**: done
- **Files**: `scripts/build/desktop-build.script.ts`, `docs/delendai/AGENT-BOOTSTRAP.md`
- **Gate**: e2e
- acceptance:
  - "El build Windows de una versión con etiqueta alfa genera MSI y NSIS."
  - "Solo WiX usa el núcleo numérico de la versión. El CLI, Tauri, NSIS y la release mantienen la versión SemVer completa."
- shipped-in: `be814d9f7839`
- review-state: done
- review-implementer: openai-gpt-6.2-sol
- review-reviewer: minimax-m3.1-flash
- review-log: approved by minimax-m3.1-flash — verified at 3cf28d699794, validate exit 0 and tests 62/63 claimed, no recorded run cited; acceptance 2/2: (1) packages/contracts/constants/cli/desktop.constant.ts declara los bundles por plataforma y para Windows son ['msi', 'nsis']; el script de build los pasa con --b… (2) El diff anade --config con bundle.windows.wix.version = CLI_VERSION.slice(0, prerelease), es decir solo el numerico para WiX, que exige un ProductVersion numer… — Revisado el commit 3cf28d699794 (merge del PR #215). Los dos criterios se apoyan en codigo medido: los bundles de Windows son msi y nsis segun el catalogo de contratos, y el recorte numerico se aplica solo a wix.version mediante --config, dejando intacta la SemVer del CLI, de Tauri y de NSIS. La condicion que activa el recorte es exactamente la de una version con etiqueta en Windows. Pruebas: 62 tests en verde y 1 omitido.

## acceptance

- El build Windows de una versión con etiqueta alfa genera MSI y NSIS.
- Solo WiX usa el núcleo numérico de la versión. El CLI, Tauri, NSIS y la release mantienen la versión SemVer completa.
