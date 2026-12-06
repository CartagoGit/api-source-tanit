---
id: x00148
title: "El bench de escaneo no falla por el ruido de la maquina"
kind: fix
status: review
type: proposal
track: general
date: 2026-12-06
last-transition-id: ab14b764-5ca8-45bc-b3eb-1515c6ef348f
last-correlation-id: ab14b764-5ca8-45bc-b3eb-1515c6ef348f
last-transition-from: in-progress
last-transition-at: 2026-12-06T22:08:37.651Z
---

# x00148 — El bench de escaneo no falla por el ruido de la maquina

## goal

Que el gate `bench:check` mida el coste por fichero del escaneo sin que la carga de la maquina lo haga pasar por una regresion.

## why

Medido el 2026-12-06, sobre el **mismo** codigo y el **mismo** worktree:

| Condicion | Resultado |
|---|---|
| Maquina descargada | 0,61x — pasa |
| Maquina a carga 20, con `nice -n 19` | 2,54x — **falla** |

El umbral es 1,6x. Es decir: el gate decidia si el escaneo es cuadratico o no segun cuanta gente estaba probando a la vez en la misma maquina.

La causa no es del codigo: es del **estimador**. El bench mide tres veces cada tamano y se queda con la **mediana**. Con contencion, la contencion solo puede **alargar** una medida, nunca acortarla: si la maquina esta ocupada, las tres medidas se alargan y la mediana se va con ellas.

Y hay un efecto escorablo: el proyecto **pequeno** se mide primero y el **grande** despues. Con la maquina ocupada, el proyecto grande (que tarda mas) es el que mas penaliza, y el ratio entre los dos se dispara sin que el codigo haya cambiado.

Esto ya bloqueó dos entregas que no tenian nada que ver con el escaneo (una de concurrency de bindings y otra de fidelidad de OpenAPI): las dos cayeron en `bench:check`.

El propio autor del gate lo avisa en su comentario: *"un gate que falla porque el CI iba cargado se acaba desactivando"*. Un gate que se puede tumbar desde fuera no vigila nada.

## non-goals

- No relajar el umbral: sigue siendo 1,6x.
- No tocar lo que el bench mide ni los proyectos sinteticos que usa.
- No hacer que el gate pase por lo que sea: el cambio es del estimador, no del criterio.

## slices

- global_gate: none

### S1 — La medida toma el minimo, que es el tiempo real
- **Status**: review
- **Files**: `scripts/gates/bench-scan.script.ts`, `docs/delendai/proposals/review/x00148-el-bench-de-escaneo-no-falla-por-el-ruido-de-la-maquina.md`
- **Gate**: lint
- **Decisions**: De las tres pasadas se toma el **menor**, no la mediana. Con contencion, el tiempo real de una operacion es el minimo de lo observado: la contencion puede esperar al proceso, nunca hacerlo ir mas rapido. El umbral no se toca — 1,6x sigue siendo 1,6x — lo que cambia es que la cifra comparada es la que de verdad mide el coste, y no la querefleja el estado de la maquina.
- acceptance:
  - "scripts/gates/bench-scan.script.ts: la medida que se compara es el menor de las tres pasadas, no la mediana."
  - "scripts/gates/bench-scan.script.ts: el umbral de 1,6x no cambia."
  - "bun run bench:check sale 0 con el escaneo lineal, medido con la maquina descargada."
- ledger: {"activeMs":389000,"agent":"minimax-m3.1-flash","at":"2026-12-06T22:08:35.107Z","generation":1,"models":[{"model":"minimax-m3.1-flash","role":"primary"}],"outcome":"accepted","phase":"create","unit":"wip/minimax-m3.1-flash/create/x00148-S1-g1/bench-noise","wallMs":2695107}
- shipped-in: `8b78b03a4b3f`
- review-state: in_review
- review-implementer: minimax-m3.1-flash

## acceptance

- scripts/gates/bench-scan.script.ts: la medida que se compara es el menor de las tres pasadas, no la mediana.
- scripts/gates/bench-scan.script.ts: el umbral de 1,6x no cambia.
- bun run bench:check sale 0 con el escaneo lineal, medido con la maquina descargada.

## Ledger
