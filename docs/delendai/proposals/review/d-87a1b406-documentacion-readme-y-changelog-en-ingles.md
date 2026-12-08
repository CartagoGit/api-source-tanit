---
id: d-87a1b406
title: "Documentacion, README y CHANGELOG en ingles"
kind: docs
status: review
type: proposal
track: general
date: 2026-12-08
delendai-version: 0.4.7
createdAt: 2026-12-08T02:01:59.622Z
last-transition-id: cbfb5874-e544-4c25-969e-fea9e0d1792b
last-correlation-id: cbfb5874-e544-4c25-969e-fea9e0d1792b
last-transition-from: in-progress
last-transition-at: 2026-12-08T17:51:23.774Z
---

# d-87a1b406 — Documentacion, README y CHANGELOG en ingles

## goal

Que la documentacion del repo, el README y el CHANGELOG esten en ingles, con el puntero obsoleto del bootstrap arreglado y un gate que lo verifique.

## why

Medido el 2026-12-08: la documentacion del repo esta en Castellano. Hay 2873 marcas de Castellano entre `docs/` (21 ficheros), el README y el CHANGELOG, y el propio repo tiene dos idiomas a la vez: el bootstrap empieza en Castellano (secciones 1 a 3.9) y lo que se anadio despues (seccion 3.10 en adelante) esta en ingles. El owner lo quiere todo en ingles. De paso, la revision de c00013 encontro dos punteros rotos que la traduccion tiene que arreglar: el bootstrap sigue nombrando la promocion de la alfa 0.3.0 cuando el repo va por la 0.4.0, y ese puntero nunca apuntaba a nada que el indice de propuestas liste; y la vinieta del changelog nombra `DelendAI:Tanit` y `DelendAI 0.3.0`, cuando la clave real es `DelendAI:api-source-tanit` y no hay fijacion de version.

## non-goals

- No reescribir el contenido: se traduce, no se inventa texto nuevo.
- No tocar los mensajes que ve el usuario: esos ya son ingles y los vigila lint:output-language.
- No cambiar la documentacion de las propuestas ya cerradas: el indice es la historia.

## slices

- global_gate: none

### S1 — S1
- **Status**: review
- **Files**: `README.md`, `CHANGELOG.md`, `docs/API.md`, `docs/CI.md`, `docs/CLI.md`, `docs/DESKTOP-INSTALL.md`, `docs/DESKTOP-PUBLISH.md`, `docs/INSTALL.md`, `docs/LANGUAGE-IR.md`, `docs/MCP-SURFACE.md`, `docs/NAMING.md`, `docs/POSTMAN.md`, `docs/RELEASE.md`, `docs/SBOM.md`, `docs/STATE.md`, `docs/UPDATER.md`, `docs/UI.md`, `docs/FRAMEWORKS.md`, `docs/delendai/AGENT-BOOTSTRAP.md`, `docs/delendai/UNIVERSAL-AGENT-BOOTSTRAP.md`
- **Gate**: lint
- **Decisions**: El repo esta hoy en Castellano y el owner lo quiere en ingles. Se traduce el contenido, no se reescribe: el texto tecnico se conserva y solo cambia el idioma. El CHANGELOG tambien, incluidas las secciones historicas, porque un changelog en dos idiomas es un changelog que nadie lee entero. De paso se arregla el puntero obsoleto del bootstrap (habla de la promocion de la alfa 0.3.0 cuando el repo va por la 0.4.0, y nunca apuntaba a nada que el indice de propuestas liste) y la vinieta del changelog que nombra `DelendAI:Tanit` y `DelendAI 0.3.0`, cuando la clave real es `DelendAI:api-source-tanit` y no hay fijacion de version. Como la release v0.4.0 ya salio publicada con las notas en castellano, las notas de esa release se actualizan tambien, para que el changelog y la release digan lo mismo.
- acceptance:
  - "tests/docs/language.spec.ts: cada documento de `docs/` y el README estan en ingles, y el test falla ante un documento que no lo esta."
  - "tests/docs/language.spec.ts: el bootstrap no nombra una version que el repo ya supero."
- ledger: {"activeMs":1089468,"agent":"minimax-m3","at":"2026-12-08T17:51:19.468Z","generation":1,"models":[{"model":"minimax-m3","role":"primary"}],"outcome":"accepted","phase":"implement","unit":"wip/minimax-m3/implement/d-87a1b406-S1-g1/documentacion-readme-y-changelog-en-ingles","wallMs":38223468}
- shipped-in: `75599c645665`
- review-state: in_review
- review-implementer: minimax-m3

### S2 — S2
- **Status**: review
- **Files**: `new:scripts/gates/lint-documentation-language.script.ts`, `new:tests/docs/language.spec.ts`
- **Gate**: lint
- **Decisions**: El gate mira los documentos de `docs/`, el README y el CHANGELOG, y busca las marcas del Castellano que ya se usan en `lint:output-language` mas las que solo aparecen en prosa. No mira el codigo: los mensajes que ve el usuario tienen su propia regla, y los comentarios del codigo se traducen con el codigo.
- acceptance:
  - "tests/docs/language.spec.ts: el gate falla ante un documento de `docs/` que no esta en ingles, y sale 0 con los documentos ya traducidos."
  - "tests/docs/language.spec.ts: el gate no mira los mensajes que ve el usuario, que son de otra regla."
- shipped-in: `9b1ebc91f773`
- review-state: in_review
- review-implementer: minimax-m3

## acceptance

- tests/docs/language.spec.ts: cada documento de `docs/` y el README estan en ingles, y el test falla ante un documento que no lo esta.
- tests/docs/language.spec.ts: el bootstrap no nombra una version que el repo ya supero.
- tests/docs/language.spec.ts: el gate falla ante un documento de `docs/` que no esta en ingles, y sale 0 con los documentos ya traducidos.
- tests/docs/language.spec.ts: el gate no mira los mensajes que ve el usuario, que son de otra regla.

## Ledger

Contributions to the proposal as a whole, one record per line.
- ledger: {"activeMs":33000,"agent":"minimax-m3","at":"2026-12-08T02:02:05.058Z","generation":1,"models":[{"model":"minimax-m3","role":"primary"}],"outcome":"accepted","phase":"create","unit":"wip/minimax-m3/create/d-87a1b406-all-g1/docs-english","wallMs":33000}
