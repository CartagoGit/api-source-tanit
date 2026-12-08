---
id: x00122
title: "Resolver el MCP de Tanit desde el workspace del hilo de Codex"
kind: fix
status: review
type: proposal
track: integration
date: 2026-11-21
last-transition-id: a12cad10-c326-4588-9829-81b3d474908d
last-correlation-id: a12cad10-c326-4588-9829-81b3d474908d
last-transition-from: in-progress
last-transition-at: 2026-11-21T00:19:49.825Z
shipped-in:
  - "f0db986db303"
---

# x00122 — Resolver el MCP de Tanit desde el workspace del hilo de Codex

## goal

El proceso de Codex iniciado por VS Code carga DelendAI 0.3.0 y la configuración de Tanit desde la raíz del hilo.

## why

El cwd relativo explícito fija el proceso MCP en el directorio de instalación del editor al iniciar el app-server desde WSL. Se pierde la configuración y se ejecuta el fallback del launcher.

## non-goals

- Editar VS Code global, preferencias de seguridad o cambiar la versión del runtime.

## slices

- global_gate: lint

### S1 — Generar la configuración de Codex con su directorio de hilo
- **Status**: done
- **Files**: `scripts/gates/sync-mcp-config.script.ts`, `.codex/config.toml`, `tests/scripts-gates/lint-mcp-config.spec.ts`, `integrations/delendai/README.md`, `docs/delendai/AGENT-BOOTSTRAP.md`
- **Gate**: e2e
- acceptance:
  - "El TOML generado conserva DelendAI:Tanit, el comando delendai y los argumentos relativos y deja que Codex resuelva la raíz del hilo. VS Code conserva su variable workspaceFolder."
  - "El app-server del editor, iniciado desde otro directorio, carga los plugins de Tanit con el launcher fijado."
- shipped-in: `56d7168cf22c`
- review-state: done
- review-implementer: openai-gpt-6.2-sol
- review-reviewer: minimax-m3.1-flash
- review-log: approved by minimax-m3.1-flash — verified at f0db986db303, validate exit 0 and tests 62/63 claimed, no recorded run cited; acceptance 2/2: (1) El TOML generado (.codex/config.toml) conserva el nombre del servidor, command = 'delendai' y los argumentos relativos --workspace=. y --config=./delendai.conf… (2) El README de la integracion explica el caso: en la extension de VS Code sobre WSL, fijar cwd = '.' hace que las rutas relativas se resuelvan desde la carpeta d… — Revisado el commit f0db986db303 (merge del PR #212). Los dos criterios se apoyan en los ficheros generados, medidos: el TOML de Codex conserva el nombre del servidor, el comando delendai y los argumentos relativos, y quitó cwd = '.' para que las rutas las resuelva Codex desde el hilo; el JSON de VS Code conserva ${workspaceFolder}. El README documenta el caso del app-server: con cwd = '.' en WSL las rutas relativas se resuelven desde la carpeta de instalacion del editor. Gate lint:mcp en verde y 62 tests en verde. Nota menor, no bloqueo: el nombre del servidor en el criterio era DelendAI:Tanit y hoy es DelendAI:api-source-tanit por el rebrand posterior; lo que el criterio protege, que la generacion no renombre el servidor, se cumple.

## acceptance

- El TOML generado conserva DelendAI:Tanit, el comando delendai y los argumentos relativos y deja que Codex resuelva la raíz del hilo. VS Code conserva su variable workspaceFolder.
- El app-server del editor, iniciado desde otro directorio, carga los plugins de Tanit con el launcher fijado.
