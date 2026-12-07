---
id: x00138
title: "Mostrar una petición sin esquema como un estado vacío"
kind: fix
status: ready
type: proposal
track: general
date: 2026-11-30
---

# x00138 — Mostrar una petición sin esquema como un estado vacío

## goal

Representar el resultado canónico de esquema ausente con el mensaje localizado del inspector de endpoints y conservar los parámetros disponibles.

## why

En Chromium, al abrir GET /api/users de un proyecto real y seleccionar Petición, el visor muestra literalmente kind: none. La Application API devuelve ese discriminante para comunicar la ausencia de esquema.

## non-goals

- Cambiar el formato de la Application API ni inferir un cuerpo por el método HTTP.

## slices

- global_gate: type

### S1 — Distinguir esquema ausente y esquema declarado
- **Status**: pending
- **Files**: `packages/app/src/app/features/endpoints/endpoint-detail.component.html`, `packages/app/src/app/features/endpoints/endpoint-detail.component.ts`, `tests/app/endpoints.spec.ts`
- **Gate**: type
- acceptance:
  - "Un esquema ausente o con variante canónica kind none muestra el mensaje localizado y no activa el visor ni Copiar ruta JSON."
  - "Los parámetros presentes se conservan. Esquemas declarados de campos o JSON Schema siguen disponibles, incluso si su contenido está vacío."
  - "Reproducir con el endpoint que originó el hallazgo en web y verificar las dos ramas con pruebas de Angular."

## acceptance

- Un esquema ausente o con variante canónica kind none muestra el mensaje localizado y no activa el visor ni Copiar ruta JSON.
- Los parámetros presentes se conservan. Esquemas declarados de campos o JSON Schema siguen disponibles, incluso si su contenido está vacío.
- Reproducir con el endpoint que originó el hallazgo en web y verificar las dos ramas con pruebas de Angular.
