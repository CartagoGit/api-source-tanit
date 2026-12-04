---
id: x00142
title: "Actualizar tar y ws para recuperar la auditoría de la minor"
kind: fix
status: done
type: proposal
track: general
date: 2026-12-04
shipped-in:
  - "07aeccde5fd80e70db6a2fd308aa65d3358f443f"
last-transition-id: cf65642c-4175-44e4-8d91-aae785d53752
last-correlation-id: cf65642c-4175-44e4-8d91-aae785d53752
last-transition-from: ready
last-transition-at: 2026-12-04T20:42:47.383Z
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
- **Status**: done
- **Files**: `package.json`, `bun.lock`, `README.md`, `new:scripts/integrations/patches/pacote@21.5.1.patch`, `new:scripts/integrations/patches/node-gyp@12.4.0.patch`, `new:tests/cli/dev-tar-compatibility.spec.ts`
- **Gate**: e2e
- acceptance:
  - "Los comandos `bun install --frozen-lockfile` y `bun audit --audit-level=high` pasan con ws 8.23.0 o posterior y tar 8.0.2 o posterior."
  - "Los comandos `bun run build:app`, `bun run test:app` y `bun run validate:package` pasan. Un escenario de extracción de paquete legítimo con pacote verifica el override real y el README documenta el requisito de Node del toolchain de desarrollo si corresponde, conservando el contrato de ejecución."
- review-state: done
- review-implementer: openai-gpt-6.2-sol
- review-reviewer: openai-gpt-5.6-luna
- review-log: approved by openai-gpt-5.6-luna — verified at 07aeccde5fd8, validate exit 0 and tests 2/2 claimed, no recorded run cited; acceptance 2/2: (1) CI 47419405711 SUCCESS; /tmp/tanit-dec4-audit-proof.json; ws 8.23.0 y tar 8.1.2. (2) CI 47419405711 SUCCESS; /tmp/tanit-dec4-pacote-mode.json confirma empaquetado/extracción y permisos.

## acceptance

- Los comandos `bun install --frozen-lockfile` y `bun audit --audit-level=high` pasan con ws 8.23.0 o posterior y tar 8.0.2 o posterior.
- Los comandos `bun run build:app`, `bun run test:app` y `bun run validate:package` pasan. Un escenario de extracción de paquete legítimo con pacote verifica el override real y el README documenta el requisito de Node del toolchain de desarrollo si corresponde, conservando el contrato de ejecución.
