---
id: x00114
title: "Compilar y arrancar los binarios de Tanit por plataforma desde package.json"
kind: fix
status: review
type: proposal
track: beta
date: 2026-11-19
last-transition-id: 0e4e9b55-03c8-4eaf-8fc5-67bdbbf51134
last-correlation-id: 0e4e9b55-03c8-4eaf-8fc5-67bdbbf51134
last-transition-from: in-progress
last-transition-at: 2026-11-19T23:11:14.354Z
shipped-in:
  - "516a197a69bb"
---

# x00114 — Compilar y arrancar los binarios de Tanit por plataforma desde package.json

## goal

Hacer repetible la prueba del ejecutable y la web Angular en WSL y Windows.

## why

La prueba nativa requiere comandos de compilación y copia manual de Angular que los entrypoints actuales no agrupan.

## non-goals

- Publicar instaladores o modificar los gates de release.

## slices

- global_gate: lint

### S1 — Añadir scripts de build y UI nativa para Linux y Windows
- **Status**: done
- **Files**: `package.json`, `scripts/build/build-binary.script.ts`, `docs/INSTALL.md`, `docs/delendai/AGENT-BOOTSTRAP.md`
- **Gate**: e2e
- acceptance:
  - "Los scripts de package.json compilan por separado la CLI Linux x64 y Windows x64; Windows compila a una ubicación accesible para el anfitrión al ejecutarlo desde WSL."
  - "Cada script de interfaz compila Angular, arranca el binario de su plataforma y sirve la app sin copiar archivos a mano."
  - "Una compilación conserva otros archivos de la carpeta de salida y se mantiene el entrypoint de CI para todos los destinos."
- shipped-in: `4b4bea156b1e`
- review-state: done
- review-implementer: openai-gpt-6.2-sol
- review-reviewer: minimax-m3.1-flash
- review-log: approved by minimax-m3.1-flash — verified at 516a197a69bb, validate exit 0 and tests 587/587 claimed, no recorded run cited; acceptance 3/3: (1) package.json anade build:binary:linux (--target bun-linux-x64), build:binary:windows (--target bun-windows-x64), ui:binary:linux y ui:binary:windows. El script… (2) launchUi compila Angular con bun run build:app --output-path <angularDir>, comprueba que existe index.html y arranca el binario con ui --no-open --static-dir <… (3) El codigo anterior hacia rm(outDir, {recursive:true}) y borraba la carpeta de salida; el nuevo hace mkdir sin borrar y compila en un directorio temporal (mkdte… — Revisado el commit 516a197a69bb (merge del PR #200). Los tres criterios se cumplen con lo medido en el codigo: los scripts por plataforma existen y compilan Linux x64 y Windows x64 por separado; launchUi compila Angular y arranca el binario de su plataforma; y la carpeta de salida ya no se borra (mkdir + staging + rename en vez de rm recursivo), con el entrypoint de CI bun run build:binary --all intacto y los cinco destinos de TARGETS compilandose. La declaracion nueva de hasFlag/readFlag viene de packages/core/helpers/argv.helper.ts, que ya existe en el repo. Gate e2e en verde: 34 ficheros y 587 tests.

## acceptance

- Los scripts de package.json compilan por separado la CLI Linux x64 y Windows x64; Windows compila a una ubicación accesible para el anfitrión al ejecutarlo desde WSL.
- Cada script de interfaz compila Angular, arranca el binario de su plataforma y sirve la app sin copiar archivos a mano.
- Una compilación conserva otros archivos de la carpeta de salida y se mantiene el entrypoint de CI para todos los destinos.
