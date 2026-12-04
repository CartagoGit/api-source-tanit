---
id: x00141
title: "Actualizar cross-spawn para cerrar el aviso crítico de Windows"
kind: fix
status: done
type: proposal
track: general
date: 2026-12-01
shipped-in:
  - "3fef64fcc93dee0ff4a8ac826068a85769381b4d"
last-transition-id: 0f8af7b3-7c41-47e5-bce4-fe4a31bd8a6d
last-correlation-id: 0f8af7b3-7c41-47e5-bce4-fe4a31bd8a6d
last-transition-from: ready
last-transition-at: 2026-12-04T20:12:06.200Z
---

# x00141 — Actualizar cross-spawn para cerrar el aviso crítico de Windows

## goal

Restablecer el gate de seguridad y las validaciones de la siguiente minor con una versión corregida de cross-spawn compatible con Angular CLI.

## why

El baseline de develop y la prueba exacta de a00022/S4 fallan en bun audit por GHSA-ghv9-86vm-4v8m. Angular CLI incorpora @modelcontextprotocol/sdk y este resuelve cross-spawn 7.0.6. Su rango permite instalar 7.1.0, identificada como corregida por https://github.com/advisories/GHSA-ghv9-86vm-4v8m.

## non-goals

- Cambiar la política del auditor, relajar su severidad, actualizar paquetes ajenos a la ruta de dependencia o reproducir el fallo del proveedor.

## slices

- global_gate: e2e

### S1 — Actualizar la resolución y comprobar la auditoría y el build
- **Status**: done
- **Files**: `bun.lock`, `package.json`
- **Gate**: e2e
- acceptance:
  - "La instalación con lockfile congelado resuelve una versión corregida de cross-spawn dentro del rango de la dependencia que lo utiliza. Revisar el diff para evitar cambios ajenos al aviso."
  - "Mantener los gates existentes. bun audit --audit-level=high, el build de Angular y la validación del PR pasan con el lockfile exacto."
- review-state: done
- review-implementer: openai-gpt-6.2-sol
- review-reviewer: openai-gpt-5.6-luna
- review-log: approved by openai-gpt-5.6-luna — verified at 3fef64fcc93d, validate exit 0 and tests 1/1 claimed, no recorded run cited; acceptance 2/2: (1) Effective code diff f124480d is one bun.lock cross-spawn@7.1.0 entry; frozen install/why and Bun audit at high passed; /tmp/tanit31-spawn-audit-proof-retry.jso… (2) CI 46707751731 SUCCESS across security-audit, benchmark, desktop, coverage, package and ci-summary; Angular production build and exact work prove passed; bench… — Independent exact-head approval for source diff f124480d delivered in integrated tip 3fef64fcc93dee0ff4a8ac826068a85769381b4d; submitted 7a9a59c4860b191d23fd7f6ee1c9d8c890098acf; no unrelated changes; security, frozen install, audit, Angular, desktop/package/coverage/CI and benchmark gates green.

## acceptance

- La instalación con lockfile congelado resuelve una versión corregida de cross-spawn dentro del rango de la dependencia que lo utiliza. Revisar el diff para evitar cambios ajenos al aviso.
- Mantener los gates existentes. bun audit --audit-level=high, el build de Angular y la validación del PR pasan con el lockfile exacto.
