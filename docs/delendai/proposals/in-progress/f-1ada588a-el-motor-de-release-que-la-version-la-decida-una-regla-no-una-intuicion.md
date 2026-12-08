---
id: f-1ada588a
title: "El motor de release: que la version la decida una regla, no una intuicion"
kind: feat
status: in-progress
type: proposal
track: general
date: 2026-12-07
delendai-version: 0.4.7
createdAt: 2026-12-07T23:57:01.925Z
last-transition-id: 3b4f51d5-0eb8-4cb1-9276-2730ebab6c96
last-correlation-id: 3b4f51d5-0eb8-4cb1-9276-2730ebab6c96
last-transition-from: ready
last-transition-at: 2026-12-07T23:57:50.792Z
---

# f-1ada588a — El motor de release: que la version la decida una regla, no una intuicion

## goal

Que la version de la release la decida una regla que se puede leer y volver a ejecutar, no una intuicion: un plan determinista que dice que version sale y por que, con un ledger que registra lo publicado y un gate que impide que se quede viejo.

## why

Hoy la version de la release la decide una persona, y el CHANGELOG se escribe a mano. La 0.4.0 (2026-12-07) salio con 733 commits de golpe y la version se decidio leyendo el diff a mano: el proceso funciona, pero no se puede repetir ni auditar. yampdf ya tiene la solucion y sus tests: la politica de versionado son datos, el motor la ejecuta, y un cambio que no toca lo que se distribuye no mueve la version. Copiar el mecanismo (no el modelo de componentes) convierte la decision en algo que se puede revisar antes de cortar el tag.

## non-goals

- No publicar en npm ni subir artefactos: la publicacion sigue siendo del dueno.
- No cambiar el ciclo de la release (PR develop a main, tag en main, rehidratacion): eso ya funciona y esta escrito en docs/RELEASE.md.
- No copiar el modelo de versiones por componente de yampdf: Tanit publica un solo paquete, y ese modelo alli existe porque hay cuatro artefactos en cuatro registros.

## slices

- global_gate: none

### S1 — S1
- **Status**: pending
- **Files**: `new:releases/policy.json`, `new:releases/state.json`, `new:scripts/release/engine/plan.script.ts`, `new:scripts/release/engine/classify.service.ts`, `new:scripts/release/engine/fingerprint.service.ts`, `new:scripts/release/engine/planner.service.ts`, `new:scripts/release/engine/version.helper.ts`, `new:tests/scripts-gates/release-plan.spec.ts`
- **Gate**: lint
- **Decisions**: Se copia el motor, no el modelo de componentes: una sola version, un solo paquete, un solo tag. La politica son datos (JSON) con un vocabulario cerrado de condiciones: el motor ejecuta las reglas, no las reimplementa, y una condicion desconocida es un error en el arranque, jamas un valor por defecto. El bump se aplica a la linea de la release anterior (el tag), no a la version que ya lleva el manifiesto: eso es lo que hace que preparar sea idempotente. La linea base es el tag, no el ledger: un ledger viejo no puede hacer que el motor versione mal. El analisis se hace sobre una revision fija de git, nunca sobre el arbol de trabajo, para que el mismo commit dé el mismo plan en cualquier maquina. Los ficheros que no se distribuyen (tests, docs, fixtures) no entran en la huella, y el literal de la version se quita antes de hashear: un bump no puede ser la causa de un cambio.
- acceptance:
  - "tests/scripts-gates/release-plan.spec.ts: el plan dice la version que sale y la regla que la decidio, y dos ejecuciones sobre el mismo commit dan el mismo plan."
  - "tests/scripts-gates/release-plan.spec.ts: un cambio que solo toca documentacion propone el mismo numero de version, y uno que toca la superficie publica propone uno mayor."
  - "tests/scripts-gates/release-plan.spec.ts: preparar dos veces la misma version no la mueve: el bump se aplica a la linea de la release anterior, no a la version que ya lleva el manifiesto."
  - "tests/scripts-gates/release-plan.spec.ts: una regla de la politica que nombra una condicion que el motor no conoce es un error duro, no un valor por defecto silencioso."
  - "tests/scripts-gates/release-plan.spec.ts: el ledger registra lo publicado y el gate falla cuando el manifiesto y el ledger discrepan."

## acceptance

- tests/scripts-gates/release-plan.spec.ts: el plan dice la version que sale y la regla que la decidio, y dos ejecuciones sobre el mismo commit dan el mismo plan.
- tests/scripts-gates/release-plan.spec.ts: un cambio que solo toca documentacion propone el mismo numero de version, y uno que toca la superficie publica propone uno mayor.
- tests/scripts-gates/release-plan.spec.ts: preparar dos veces la misma version no la mueve: el bump se aplica a la linea de la release anterior, no a la version que ya lleva el manifiesto.
- tests/scripts-gates/release-plan.spec.ts: una regla de la politica que nombra una condicion que el motor no conoce es un error duro, no un valor por defecto silencioso.
- tests/scripts-gates/release-plan.spec.ts: el ledger registra lo publicado y el gate falla cuando el manifiesto y el ledger discrepan.

## Ledger

Contributions to the proposal as a whole, one record per line.
- ledger: {"activeMs":165490,"agent":"minimax-m3.1-flash","at":"2026-12-07T23:57:06.177Z","generation":1,"models":[{"model":"minimax-m3.1-flash","role":"primary"}],"outcome":"accepted","phase":"create","unit":"wip/minimax-m3.1-flash/create/f-1ada588a-all-g1/release-engine","wallMs":165490}
