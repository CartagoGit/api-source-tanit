---
id: x-fb005775
title: "El workflow que el bot ejecuta de verdad es el de la rama por defecto, no el de la rama de integracion"
kind: fix
status: review
type: proposal
track: general
date: 2026-12-07
delendai-version: 0.4.7
createdAt: 2026-12-07T21:15:08.936Z
last-transition-id: 8c64f22b-a525-4db6-b691-503421b226cc
last-correlation-id: 8c64f22b-a525-4db6-b691-503421b226cc
last-transition-from: in-progress
last-transition-at: 2026-12-07T22:02:13.759Z
---

# x-fb005775 — El workflow que el bot ejecuta de verdad es el de la rama por defecto, no el de la rama de integracion

## goal

Que el workflow que GitHub ejecuta de verdad para el bot de auto-aprobacion sea el que el repo mantiene, y que la divergencia entre la rama por defecto y la rama de integracion sea visible antes de que rompa algo.

## why

Medido el 2026-12-07: el workflow que dispara pull_request_target se carga en el contexto de la rama por defecto, que en este repositorio es main, no en el de la rama base del PR. La prueba esta en los logs: los PR #366 y #370, los dos con base develop, descargaron 'actions/github-script@v7', y v7 solo existe en la copia de main; develop declara v9 desde el 2026-12-01. La documentacion de GitHub lo dice igual: para pull_request_target, GITHUB_REF es la rama por defecto. La consecuencia es que el bot de auto-aprobacion ejecuta la copia de main, que va 706 commits atras: aprueba el PR (eso funciona) pero el paso de auto-merge muere en rojo porque la mutacion GraphQL devuelve 'Pull request is in unstable status' (el PR esta unstable porque el check del propio bot sigue en curso) y el guard que captura ese refusal solo existia en develop. La causa de fondo es que main no puede recibir un arreglo parcial: su arbol propio falla la auditoria de seguridad por el aviso critico de cross-spawn 7.0.6, y su package.json no referencia los ficheros que develop tiene. El unico camino que arregla las dos cosas es la promocion, que es una decision de release.

## non-goals

- No cambiar la politica de integracion: ni las ramas, ni el metodo de merge, ni los checks que exige la proteccion.
- No tocar las dependencias de la rama por defecto en este slice: sus avisos de seguridad se resuelven con la promocion, que es una decision de release.
- No anadir una variable de repositorio ni un secreto.

## slices

- global_gate: none

### S1 — S1
- **Status**: review
- **Files**: `new:scripts/gates/lint-default-branch-workflow.script.ts`, `new:tests/scripts-gates/default-branch-workflow.spec.ts`, `docs/CI.md`
- **Gate**: lint
- **Decisions**: El gate es un informe, no un fallo: mientras la promocion no llegue a main, fallar el gate dejaria develop en rojo por una causa que no se puede arreglar desde develop, y un gate rojo perpetuo es un gate que nadie mira. Lo que hace es imprimir la divergencia con el remedy. El slice no incluye la promocion: publicar 706 commits en main con una version que ya esta etiquetada es una decision de release, con su bump de version, su seccion de CHANGELOG y sus secretos de firma. Lo que este slice deja es el diagnosis automatico, para que la divergencia no vuelva a ser invisible.
- acceptance:
  - "tests/scripts-gates/default-branch-workflow.spec.ts: el gate detecta que el workflow que dispara pull_request_target en la rama por defecto no lleva el guard que captura el refusal 'is in unstable status'."
  - "tests/scripts-gates/default-branch-workflow.spec.ts: el gate pasa cuando la copia de la rama por defecto lleva el guard."
  - "tests/scripts-gates/default-branch-workflow.spec.ts: el gate nombra el fichero y la rama donde esta la divergencia, no solo que hay un problema."
  - "tests/scripts-gates/default-branch-workflow.spec.ts: el gate no necesita token ni red: lee las dos copias con git."
- ledger: {"activeMs":780000,"agent":"minimax-m3.1-flash","at":"2026-12-07T22:02:11.284Z","generation":1,"models":[{"model":"minimax-m3.1-flash","role":"primary"}],"outcome":"accepted","phase":"create","unit":"wip/minimax-m3.1-flash/create/x-fb005775-all-g1/default-branch-workflow","wallMs":2810284}
- shipped-in: `1b89e86f9337`
- review-state: in_review
- review-implementer: minimax-m3.1-flash

## acceptance

- tests/scripts-gates/default-branch-workflow.spec.ts: el gate detecta que el workflow que dispara pull_request_target en la rama por defecto no lleva el guard que captura el refusal 'is in unstable status'.
- tests/scripts-gates/default-branch-workflow.spec.ts: el gate pasa cuando la copia de la rama por defecto lleva el guard.
- tests/scripts-gates/default-branch-workflow.spec.ts: el gate nombra el fichero y la rama donde esta la divergencia, no solo que hay un problema.
- tests/scripts-gates/default-branch-workflow.spec.ts: el gate no necesita token ni red: lee las dos copias con git.

## Ledger

Contributions to the proposal as a whole, one record per line.
- ledger: {"activeMs":1334483,"agent":"minimax-m3.1-flash","at":"2026-12-07T21:15:20.908Z","generation":1,"models":[{"model":"minimax-m3.1-flash","role":"primary"}],"outcome":"accepted","phase":"create","unit":"wip/minimax-m3.1-flash/create/x-fb005775-all-g1/default-branch-workflow","wallMs":2815174}
