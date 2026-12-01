---
id: x00141
title: "Actualizar cross-spawn para cerrar el aviso crítico de Windows"
kind: fix
status: ready
type: proposal
track: general
date: 2026-12-01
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
- **Status**: review
- **Files**: `bun.lock`, `package.json`
- **Gate**: e2e
- acceptance:
  - "La instalación con lockfile congelado resuelve una versión corregida de cross-spawn dentro del rango de la dependencia que lo utiliza. Revisar el diff para evitar cambios ajenos al aviso."
  - "Mantener los gates existentes. bun audit --audit-level=high, el build de Angular y la validación del PR pasan con el lockfile exacto."
- review-state: in_review
- review-implementer: openai-gpt-6.2-sol

## acceptance

- La instalación con lockfile congelado resuelve una versión corregida de cross-spawn dentro del rango de la dependencia que lo utiliza. Revisar el diff para evitar cambios ajenos al aviso.
- Mantener los gates existentes. bun audit --audit-level=high, el build de Angular y la validación del PR pasan con el lockfile exacto.
