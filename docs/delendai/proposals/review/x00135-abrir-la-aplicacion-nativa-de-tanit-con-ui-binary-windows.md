---
id: x00135
title: "Abrir la aplicación nativa de Tanit con ui:binary:windows"
kind: fix
status: review
type: proposal
track: general
date: 2026-11-30
last-transition-id: a4a4c5b9-fd12-4e5a-a9df-833ba386de52
last-correlation-id: a4a4c5b9-fd12-4e5a-a9df-833ba386de52
last-transition-from: in-progress
last-transition-at: 2026-11-30T14:38:24.109Z
---

# x00135 — Abrir la aplicación nativa de Tanit con ui:binary:windows

## goal

El comando ui:binary:windows abre Tanit.exe en su propia ventana desde Windows o WSL. Reutiliza la pareja portable de dist cuando existe y comparte la compilación nativa de escritorio en Windows.

## why

El comando que el usuario probó compila el CLI apisrc-windows-x64.exe y ejecuta un servidor HTTP que deja una terminal abierta. Ya existe un ejecutable GUI Tauri y un sidecar probado desde dist/desktop/windows por WebView2 y stdio, incluso abriendo la ruta WSL directamente desde Windows. El script habitual debe llevar a esa aplicación.

## non-goals

- Conservar build:binary:windows como compilación del CLI y ui:web como modo de navegador.
- Usar el flujo y el SDK de escritorio existentes para construir el portable de Windows. La ejecución desde WSL parte del portable que ya se ha construido.

## slices

- global_gate: type

### S1 — Compartir la salida portable y lanzar la ventana Tauri
- **Status**: review
- **Files**: `package.json`, `scripts/build/desktop-build.script.ts`, `README.md`, `docs/DESKTOP-INSTALL.md`, `new:tests/e2e/desktop-launch.test.ts`
- **Gate**: type
- acceptance:
  - "ui:binary:windows valida y abre dist/desktop/windows/Tanit.exe junto con apisrc.exe. En Windows puede producir primero esa pareja con el build portable existente. En WSL una pareja ausente genera un error con el comando nativo concreto, sin iniciar el CLI web."
  - "build:binary:windows y desktop:portable:windows conservan sus funciones; README e instalación aclaran cuál abre la ventana, dónde queda cada ejecutable y qué host compila el portable."
  - "Comprobar el comando exacto desde WSL con el ejecutable GUI real y una prueba de error cuando falta el sidecar. Validar la ruta de Windows y los gates de Tanit."
- review-state: in_review
- review-implementer: openai-gpt-6.2-sol
- shipped-in: `ca6ddd872303`

## acceptance

- ui:binary:windows valida y abre dist/desktop/windows/Tanit.exe junto con apisrc.exe. En Windows puede producir primero esa pareja con el build portable existente. En WSL una pareja ausente genera un error con el comando nativo concreto, sin iniciar el CLI web.
- build:binary:windows y desktop:portable:windows conservan sus funciones; README e instalación aclaran cuál abre la ventana, dónde queda cada ejecutable y qué host compila el portable.
- Comprobar el comando exacto desde WSL con el ejecutable GUI real y una prueba de error cuando falta el sidecar. Validar la ruta de Windows y los gates de Tanit.
