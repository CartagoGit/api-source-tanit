---
id: x-e1ad74d9
title: "El bot que aprueba los PR arranca de verdad: la politica de eventos de GitHub Actions lo bloqueaba"
kind: fix
status: review
type: proposal
track: general
date: 2026-12-07
delendai-version: 0.4.6
createdAt: 2026-12-07T00:47:41.826Z
last-transition-id: 3accba11-713b-45de-92a9-b2a4215524b0
last-correlation-id: 3accba11-713b-45de-92a9-b2a4215524b0
last-transition-from: in-progress
last-transition-at: 2026-12-07T20:01:08.099Z
---

# x-e1ad74d9 — El bot que aprueba los PR arranca de verdad: la politica de eventos de GitHub Actions lo bloqueaba

## goal

Que el workflow auto-approve arranque de verdad en este repositorio publico, y que el arreglo sea reproducible por cualquiera y verificable por un gate, no dependa de una sesion concreta.

## why

Medido el 2026-12-07: de los 100 runs de auto-approve que GitHub tiene registrados, 49 acaban en failure, 43 en startup_failure, 5 en success y 3 en skipped. Los startup_failure empiezan el 2026-12-04T20:13:20Z, tres dias antes de que x00147 tocara el workflow. La anotacion del run lo dice literal: GitHub restricts pull_request_target on public repositories by default; to allow the event trigger, configure an Actions policy. El repo es publico (visibility public, owner_type User) y auto-approve dispara con pull_request_target, el unico evento del repo que lo hace. x00147 quito vars.OWNER y anadio edited al trigger, pero el trigger seguia sin arrancar: la causa no era la variable, era la politica de eventos por defecto que GitHub aplica a los repos publicos y que bloquea pull_request_target.

## non-goals

- No cambiar el metodo de merge ni la politica de proteccion de ramas.
- No reescribir el workflow para que el bot fusione: un merge con GITHUB_TOKEN no dispara los workflows de la rama base.
- No hacer que el bot apruebe PR de otra gente: la condicion de dueno se queda.

## slices

- global_gate: none

### S1 — La politica de eventos queda declarada en el repo, verificada por un gate y aplicada por un script
- **Status**: review
- **Files**: `new:scripts/gates/lint-actions-event-policy.script.ts`, `new:tests/scripts-gates/actions-event-policy.spec.ts`, `new:scripts/build/ensure-actions-policy.script.ts`, `new:.github/actions-policy.json`, `docs/CI.md`, `package.json`, `docs/delendai/proposals/ready/fixes/x-e1ad74d9-el-bot-que-aprueba-los-pr-arranca-de-verdad-la-politica-de-eventos-de-github-actions-lo-bloqueaba.md`
- **Gate**: lint
- **Decisions**: El arreglo es una politica de Actions a nivel de repositorio, no un fichero del repo: es configuracion del host, y por eso no puede vivir en un commit. Lo que si vive en el repo es la **declaracion** de lo que el repo permite (`.github/actions-policy.json`), el **gate** que la comprueba sin red, y el **script** que la aplica contra el repositorio real. La declaracion es la unica fuente: el gate la lee y el script la aplica, asi que no pueden divergir. El gate es offline a proposito: `lint` se corre en cada push y en local, y un gate que necesita token es un gate que nadie corre. El script que aplica la politica si necesita token, y por eso es idempotente: aplicarlo dos veces deja una sola politica.
- acceptance:
  - "tests/scripts-gates/actions-event-policy.spec.ts: el gate sale con codigo 0 cuando la politica de eventos permite pull_request_target de forma explicita."
  - "tests/scripts-gates/actions-event-policy.spec.ts: el gate sale con codigo distinto de cero y nombra el evento que falta cuando no hay ninguna politica."
  - "tests/scripts-gates/actions-event-policy.spec.ts: el gate falla cuando la politica existe pero no incluye pull_request_target entre los eventos permitidos."
  - "tests/scripts-gates/actions-event-policy.spec.ts: el script que crea la politica es idempotente: ejecutarlo dos veces no deja dos politicas."
- shipped-in: `04a1b09a662d`
- review-state: in_review
- review-implementer: minimax-m3.1-flash

## acceptance

- tests/scripts-gates/actions-event-policy.spec.ts: el gate sale con codigo 0 cuando la politica de eventos permite pull_request_target de forma explicita.
- tests/scripts-gates/actions-event-policy.spec.ts: el gate sale con codigo distinto de cero y nombra el evento que falta cuando no hay ninguna politica.
- tests/scripts-gates/actions-event-policy.spec.ts: el gate falla cuando la politica existe pero no incluye pull_request_target entre los eventos permitidos.
- tests/scripts-gates/actions-event-policy.spec.ts: el script que crea la politica es idempotente: ejecutarlo dos veces no deja dos politicas.

## Ledger

Contributions to the proposal as a whole, one record per line.
- ledger: {"agent":"minimax-m3.1-flash","at":"2026-12-07T00:47:46.570Z","generation":1,"models":[{"model":"minimax-m3.1-flash","role":"primary"}],"phase":"create","unit":"wip/minimax-m3.1-flash/create/x-e1ad74d9-all-g1/actions-event-policy"}
- ledger: {"activeMs":1056542,"agent":"minimax-m3.1-flash","at":"2026-12-07T20:01:06.542Z","generation":2,"models":[{"model":"minimax-m3.1-flash","role":"primary"}],"outcome":"accepted","phase":"create","unit":"wip/minimax-m3.1-flash/create/x-e1ad74d9-all-g2/actions-event-policy","wallMs":1056542}
