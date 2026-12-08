---
id: c00013
title: "Preparar la alfa 0.3.0-alpha.1 de Tanit"
kind: chore
status: review
type: proposal
track: release
date: 2026-11-21
last-transition-id: b7d7efe9-9b4a-49d7-b6f9-1531b6760237
last-correlation-id: b7d7efe9-9b4a-49d7-b6f9-1531b6760237
last-transition-from: in-progress
last-transition-at: 2026-11-21T04:19:44.095Z
shipped-in:
  - "812cbf64b0f2"
---

# c00013 — Preparar la alfa 0.3.0-alpha.1 de Tanit

## goal

Promover una alfa verificable de Tanit y documentar la apertura del ejecutable de Windows.

## why

Publicar los avances desde 0.2.0 durante la iteración de la experiencia de escritorio.

## non-goals

- Cambiar las reglas de firma o certificar los instaladores de escritorio.

## slices

- global_gate: lint

### S1 — Sincronizar la versión y preparar las notas de publicación
- **Status**: done
- **Files**: `package.json`, `packages/desktop/tauri.conf.json`, `packages/contracts/constants/cli/cli-version.constant.ts`, `CHANGELOG.md`, `docs/DESKTOP-INSTALL.md`, `docs/delendai/AGENT-BOOTSTRAP.md`
- **Gate**: lint
- acceptance:
  - "La versión 0.3.0-alpha.1 es coherente entre paquete, CLI y Tauri y se clasifica como prerelease alfa."
  - "El changelog cubre los cambios de producto desde 0.2.0 y la documentación explica el icono al ejecutar desde WSL."
  - "La promoción a main supera sus validaciones y el tag crea la prerelease con sus binarios autocontenidos."
- shipped-in: `54e294eb6ee9`
- review-state: done
- review-implementer: openai-gpt-6.2-sol
- review-reviewer: minimax-m3
- review-log: approved by minimax-m3 — verified at 812cbf64b0f2, validate exit 0 and tests 2/2 claimed, no recorded run cited; acceptance 3/3: (1) En el commit 812cbf64b0f2 (merge del PR #214) las tres copias suben juntas: package.json pasa de 0.2.0 a 0.3.0-alpha.1, cli-version.constant.ts declara CLI_VER… (2) El commit anade la seccion '## 0.3.0-alpha.1 (2026-11-21) — Primera prueba de la aplicacion portable' y sus notas cubren los 10 commits de producto del rango v… (3) El tag v0.3.0-alpha.1 existe y apunta a 8748c31f, que es el commit de fusion del PR #216 (base main, MERGED); git merge-base --is-ancestor lo confirma en main,… — Revisado con un revisor independiente (delivery_verifier), que leyo el diff, ejecuto el gate de canal sobre el commit revisado y consulted GitHub (PR #214 y #216, tag, release y assets). Los tres criterios estan cumplidos con evidencia medida. Dos seguimiento sin bloqueo, que quedan anotados para su propia propuesta: (a) el bootstrap se queda con un puntero obsoleto a la promotion de la alfa 0.3.0 cuando el repo ya va por la 0.4.0, y ese puntero nunca apuntaba a nada que el indice de propuestas liste; (b) la vinieta del changelog nombra DelendAI:Tanit y DelendAI 0.3.0, cuando la clave real es DelendAI:api-source-tanit y no hay fijacion de version. Ademas, la slice dejo roto el build del instalador de Windows con una version prerelease (WiX exige ProductVersion numerica); lo arreglo una slice posterior (be814d9f) antes del tag.

## acceptance

- La versión 0.3.0-alpha.1 es coherente entre paquete, CLI y Tauri y se clasifica como prerelease alfa.
- El changelog cubre los cambios de producto desde 0.2.0 y la documentación explica el icono al ejecutar desde WSL.
- La promoción a main supera sus validaciones y el tag crea la prerelease con sus binarios autocontenidos.
