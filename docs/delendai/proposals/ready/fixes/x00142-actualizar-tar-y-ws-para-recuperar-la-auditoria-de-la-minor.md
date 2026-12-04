---
id: x00142
title: "Actualizar tar y ws para recuperar la auditoría de la minor"
kind: fix
status: ready
type: proposal
track: general
date: 2026-12-04
---

# x00142 — Actualizar tar y ws para recuperar la auditoría de la minor

## goal

Resolver los avisos de nivel alto en dos dependencias de desarrollo y desbloquear la validación del candidato.

## why

El baseline de develop y a00022/S4 fallan en bun audit --audit-level=high. jsdom admite ws 8.23.0. Los rangos de pacote y node-gyp bloquean la versión corregida de tar, 8.0.2 o posterior. Avisos de referencia: https://github.com/advisories/GHSA-7c32-79xj-j3jp y https://github.com/advisories/GHSA-37g9-w4hg-h9qr.

## non-goals

- Suprimir avisos, cambiar los umbrales de CI, reproducir fallos de terceros o actualizar dependencias ajenas.

## slices

- global_gate: e2e

### S1 — Resolver las versiones corregidas y probar la compatibilidad
- **Status**: review
- **Files**: `package.json`, `bun.lock`, `README.md`, `new:scripts/integrations/patches/pacote@21.5.1.patch`, `new:scripts/integrations/patches/node-gyp@12.4.0.patch`, `new:tests/cli/dev-tar-compatibility.spec.ts`
- **Gate**: e2e
- acceptance:
  - "Los comandos `bun install --frozen-lockfile` y `bun audit --audit-level=high` pasan con ws 8.23.0 o posterior y tar 8.0.2 o posterior."
  - "Los comandos `bun run build:app`, `bun run test:app` y `bun run validate:package` pasan. Un escenario de extracción de paquete legítimo con pacote verifica el override real y el README documenta el requisito de Node del toolchain de desarrollo si corresponde, conservando el contrato de ejecución."
- review-state: in_review
- review-implementer: openai-gpt-6.2-sol

## acceptance

- Los comandos `bun install --frozen-lockfile` y `bun audit --audit-level=high` pasan con ws 8.23.0 o posterior y tar 8.0.2 o posterior.
- Los comandos `bun run build:app`, `bun run test:app` y `bun run validate:package` pasan. Un escenario de extracción de paquete legítimo con pacote verifica el override real y el README documenta el requisito de Node del toolchain de desarrollo si corresponde, conservando el contrato de ejecución.
