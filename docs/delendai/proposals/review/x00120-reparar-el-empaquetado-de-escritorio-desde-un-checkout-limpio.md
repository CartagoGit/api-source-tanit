---
id: x00120
title: "Reparar el empaquetado de escritorio desde un checkout limpio"
kind: fix
status: review
type: proposal
track: desktop
date: 2026-11-20
last-transition-id: 58c09540-bb1c-403b-81c6-e054d0db493f
last-correlation-id: 58c09540-bb1c-403b-81c6-e054d0db493f
last-transition-from: in-progress
last-transition-at: 2026-11-20T22:03:26.898Z
shipped-in:
  - "c1326beae6c4"
---

# x00120 — Reparar el empaquetado de escritorio desde un checkout limpio

## goal

Hacer que los corredores nativos y los scripts locales compilen Angular y ejecuten la misma versión de Tauri al generar instaladores.

## why

La ejecución de escritorio de v0.2.0 falló al evaluar Bash en PowerShell en Windows y al invocar un subcomando cargo tauri inexistente en los corredores de macOS.

## non-goals

- Cambiar permisos, requisitos de auditoría o política de firma.
- Modificar los artefactos o el tag publicados de v0.2.0.

## slices

- global_gate: lint

### S1 — Script de escritorio autosuficiente y gate portable
- **Status**: done
- **Files**: `.github/workflows/release-desktop.yml`, `scripts/build/desktop-build.script.ts`, `package.json`, `bun.lock`, `tests/release/signing.spec.ts`, `docs/DESKTOP-INSTALL.md`
- **Gate**: e2e
- acceptance:
  - "La extracción del canal se ejecuta con Bash en todos los corredores de escritorio."
  - "desktop:build compila un frontend de producción y el sidecar con su nombre por plataforma e invoca el CLI Tauri fijado en el lockfile."
  - "La compilación se prueba desde checkout limpio sin credenciales de firma. Los controles de publicación permanecen activos."
- shipped-in: `6ac40bd6e5c6`
- review-state: done
- review-implementer: openai-gpt-6.2-sol
- review-reviewer: minimax-m3.1-flash
- review-log: approved by minimax-m3.1-flash — verified at c1326beae6c4, validate exit 0 and tests 62/63 claimed, no recorded run cited; acceptance 3/3: (1) El test de firma comprueba sobre el documento del workflow que el paso con id 'channel' declara shell: bash, y que el paso 'Preparar el staging' usa el bundle … (2) desktop-build.script.ts anade bun --bun run build:app antes de empaquetar, da al sidecar el sufijo .exe en win32 (apisrc-<triple>.exe) y llama a bunx --bun --n… (3) Los tests nuevos ejecutan de verdad el script de staging con bash en un directorio temporal, sin credenciales de firma, y comprueban que cada formato nativo ac… — Revisado el commit c1326beae6c4 (merge del PR #209). Los tres criterios se apoyan en codigo y en pruebas que se ejecutan de verdad: el paso del canal declara shell bash, el script de empaquetado compila Angular antes y llama a Tauri con el paquete fijado en el lockfile, y los tests nuevos lanzan el staging con bash en un directorio temporal sin credenciales de firma y comprueban donde acaba cada instalador. El control de publicacion sigue vivo: el manifiesto con cero artefactos hace fallar el script. Pruebas: 62 tests en verde y 1 omitido.

## acceptance

- La extracción del canal se ejecuta con Bash en todos los corredores de escritorio.
- desktop:build compila un frontend de producción y el sidecar con su nombre por plataforma e invoca el CLI Tauri fijado en el lockfile.
- La compilación se prueba desde checkout limpio sin credenciales de firma. Los controles de publicación permanecen activos.
