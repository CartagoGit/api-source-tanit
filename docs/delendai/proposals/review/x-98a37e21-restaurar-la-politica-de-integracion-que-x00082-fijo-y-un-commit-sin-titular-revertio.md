---
id: x-98a37e21
title: "Restaurar la politica de integracion que x00082 fijo y un commit sin titular revertio"
kind: fix
status: review
type: proposal
track: general
date: 2026-12-05
delendai-version: 0.3.0
createdAt: 2026-12-05T10:34:53.889Z
last-transition-id: b0912a04-760e-42bb-9b2c-93e73245da46
last-correlation-id: b0912a04-760e-42bb-9b2c-93e73245da46
last-transition-from: in-progress
last-transition-at: 2026-12-05T17:16:30.374Z
---

# x-98a37e21 — Restaurar la politica de integracion que x00082 fijo y un commit sin titular revertio

## goal

Que `delendai.config.json` vuelva a declarar `deleteMergedWorkRef` en `true` —lo que `x00082` fijo y lo que `CONTRIBUTING.md` documenta— y que un gate impida que el documento y la configuracion vuelvan a separarse.

## why

El commit `5154f45b` ("chore(wip): keep the uncommitted work found at start", 9 de noviembre) guardo un trabajo que estaba sin commitear y de paso revirtio `deleteMergedWorkRef`, que `x00082` habia fijado en `true` tres semanas antes. La decision de `x00082` —que el repositorio documenta y el gate `lint:work-refs` vigila— es que en este repo una unidad publica **una propuesta entera con sus slices**, asi que borrar la rama de la publicacion al integrar no deja slice sin publicar. El efecto se ve en las ramas: las refs de trabajo ya integradas se quedan porque la politica dice que no se borren, y el reconciliador no las recoge. Un commit sin titular no puede ser la ultima palabra sobre una politica que el repositorio documenta en dos sitios.

Lo que ese mismo commit toco **no** se toca aqui. `requireLatestIntegration` y `releaseRequiredApprovals` se movieron el mismo dia, y estan bien donde estan: el gate `branch-protection.script.ts` deriva de `requireLatestIntegration` el modo estricto de los checks, y `releaseRequiredApprovals` el numero de aprobaciones de la rama de release — las dos cifras coinciden con la proteccion **viva** de GitHub (`develop` con `strict: false` y `main` con `strict: true`, sin aprobaciones exigidas) y con lo que el repositorio ha decidido. Cambiarlas aqui moveria un gate que hoy dice la verdad. La propuesta devuelve lo que el repositorio decidio y no lo que el commit toco de mas.

## non-goals

- No cambiar `requireLatestIntegration` ni `releaseRequiredApprovals`: los deriva el gate de proteccion de ramas de la proteccion viva de GitHub, y moverlos descolocaria dos gates que hoy coinciden.
- No cambiar la semantica de la plantilla de la rama de trabajo: eso es de Delendai y va en su propia propuesta.
- No tocar el gate `lint:work-refs` ni el guard: ya hacen lo que deben.
- No reescribir las ramas que el commit sin titular dejo: la politica restaurada las borra cuando su contenido esta en `develop`.

## slices

- global_gate: none

### S1 — La politica vuelve y un gate la impide volver a revertirse
- **Status**: review
- **Files**: `delendai.config.json`, `CONTRIBUTING.md`, `package.json`, `scripts/gates/lint-integration-policy.script.ts`, `tests/scripts-gates/integration-policy.spec.ts`
- **Gate**: lint
- **Decisions**: `deleteMergedWorkRef` vuelve a `true`, que es lo que `x00082` fijo y lo que `CONTRIBUTING.md` documenta. El gate compara la configuracion con el documento para **las tres filas que el documento declara** —`mergeMethod`, `linearHistory` y `deleteMergedWorkRef`— y el valor esperado vive en el gate: un documento que se corrige a si mismo no puede servir de referencia. El gate, sus pruebas y el cableado de `package.json` van en el mismo slice que los valores porque no tienen sentido por separado: un gate que compara contra un documento que no dice nada falla al entrar, y una politica sin gate se revierte otra vez sin que nadie lo diga. `requireLatestIntegration` y `releaseRequiredApprovals` quedan fuera a proposito: los deriva el gate de proteccion de ramas de la proteccion viva de GitHub, y este gate compara lo que el documento escribe, no lo que GitHub tiene.
- acceptance:
  - ""`bun -e 'const c = await Bun.file(\"delendai.config.json\").json(); console.log(c.development.integration.deleteMergedWorkRef)'` imprime `true`.""
  - ""`grep -n 'deleteMergedWorkRef' CONTRIBUTING.md` nombra un valor y el gate `lint:integration-policy` comprueba que es el mismo que el de `delendai.config.json`.""
  - ""En `tests/scripts-gates/integration-policy.spec.ts`, un caso cambia en memoria `deleteMergedWorkRef` a false y el gate falla nombrando el valor esperado y el encontrado.""
  - ""En `tests/scripts-gates/integration-policy.spec.ts`, un caso cambia en memoria `releaseRequiredApprovals` a 0 y el gate **no** lo reporta: esa cifra la vigila el gate de proteccion de ramas, no este.""
  - ""`bun run lint` incluye el gate nuevo y sale 0 con la configuracion actual.""
  - ""`bun run lint:work-refs` sale 0 y sigue diciendo que ningun resto de trabajo ya integrado se queda.""
- ledger: {"activeMs":816000,"agent":"minimax-m3.1-flash","at":"2026-12-05T17:16:28.397Z","generation":1,"models":[{"model":"minimax-m3.1-flash","role":"primary"}],"outcome":"accepted","phase":"create","unit":"wip/minimax-m3.1-flash/create/x-98a37e21-all-g1/restore-integration-policy","wallMs":21010397}
- shipped-in: `51e6c30b5759`
- review-state: in_review
- review-implementer: minimax-m3.1-flash

## acceptance

- "`bun -e 'const c = await Bun.file("delendai.config.json").json(); console.log(c.development.integration.deleteMergedWorkRef)'` imprime `true`."
- "`grep -n 'deleteMergedWorkRef' CONTRIBUTING.md` nombra un valor y el gate `lint:integration-policy` comprueba que es el mismo que el de `delendai.config.json`."
- "En `tests/scripts-gates/integration-policy.spec.ts`, un caso cambia en memoria `deleteMergedWorkRef` a false y el gate falla nombrando el valor esperado y el encontrado."
- "En `tests/scripts-gates/integration-policy.spec.ts`, un caso cambia en memoria `releaseRequiredApprovals` a 0 y el gate **no** lo reporta: esa cifra la vigila el gate de proteccion de ramas, no este."
- "`bun run lint` incluye el gate nuevo y sale 0 con la configuracion actual."
- "`bun run lint:work-refs` sale 0 y sigue diciendo que ningun resto de trabajo ya integrado se queda."

## Ledger

Contributions to the proposal as a whole, one record per line.
- ledger: {"activeMs":816698,"agent":"minimax-m3.1-flash","at":"2026-12-05T10:35:03.463Z","generation":1,"models":[{"model":"minimax-m3.1-flash","role":"primary"}],"outcome":"accepted","phase":"create","unit":"wip/minimax-m3.1-flash/create/x-98a37e21-all-g1/restore-integration-policy","wallMs":24089235}
