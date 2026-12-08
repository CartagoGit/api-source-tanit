---
id: x00147
title: "El bot que aprueba los PR vuelve a arrancar y no depende de una variable que no existe"
kind: fix
status: review
type: proposal
track: general
date: 2026-12-06
last-transition-id: dd9eae5e-7b02-4ddf-89f5-3a880008d1b7
last-correlation-id: dd9eae5e-7b02-4ddf-89f5-3a880008d1b7
last-transition-from: in-progress
last-transition-at: 2026-12-08T01:57:30.536Z
---

# x00147 — El bot que aprueba los PR vuelve a arrancar y no depende de una variable que no existe

## goal

Que el workflow `auto-approve` vuelva a arrancar, y que approve y active el auto-merge de los PR del dueño sin depender de una variable de repositorio que no existe.

## why

Medido el 2026-12-06: de los 40 runs de `auto-approve` que GitHub ha registrado, **39 terminan en `startup_failure`** y 1 en `skipped`. El workflow no arranca: muere en el mismo instante en que se crea (`run_started_at == created_at`), sin crear ningún job y sin dejar check-run. GitHub lo describe con su mensaje genérico —"This run likely failed because of a workflow file issue"— y no da más detalle.

El efecto se ve desde fuera: el PR se queda en `BLOCKED` esperando una aprobación que no llega, y **la persona que tiene que dar esa aprobación no puede**: GitHub no permite aprobar el propio PR, así que el botón "Approve" nunca aparece para el autor. Por eso el repositorio tiene este workflow: para que la aprobación la dé **otra identidad**, el bot.

Con el bot parado, la puerta queda cerrada sin que nadie pueda abrirla.

Tres hechos medidos que apuntan a la causa:

1. `auto-approve.yml` es el **único** workflow del repositorio que usa `vars.OWNER`, y el repositorio **no tiene ninguna variable** (`total_count: 0`). La expresión del `if:` depende de algo que no está.
2. Es también el **único** workflow con `pull_request_target`. Todos los demás (`push`, `workflow_run`, `workflow_dispatch`) arrancan sin problema.
3. El YAML **parsea** y el gate `lint:workflows` lo da por bueno: el fallo no es de sintaxis.

El arreglo no es una conjetura sobre el sintoma: es dejar de depender de la variable que no existe. El dueño se puede leer del propio repositorio, con `github.repository_owner`, que está disponible siempre y no hay que declarar nada.

De paso, el disparador no incluía `edited`. Un PR al que se le cambia la rama base (`gh pr edit --base`) dispara `edited`, no `synchronize`, así que el bot no volvía a correr: un PR retargeteado se quedaba esperando una aprobación que nadie iba a dar. Es el caso de los tres PR de dependabot, que hubo que fusionar a mano.

## non-goals

- No cambiar la politica de integracion: ni las ramas, ni el metodo de merge, ni los checks que la proteccion exige.
- No anadir una variable de repositorio: el repo no declara variables y no va a empezar a hacerlo por un workflow.
- No hacer que el bot fusione PRs: un merge con `GITHUB_TOKEN` no dispara los workflows de la rama base, y la validacion del push se quedaria sin correr.

## slices

- global_gate: none

### S1 — El bot arranca, no depende de una variable inexistente y se re-arma al cambiar la base
- **Status**: review
- **Files**: `.github/workflows/auto-approve.yml`, `docs/delendai/proposals/review/x00147-el-bot-que-aprueba-los-pr-vuelve-a-arrancar-y-no-depende-de-una-variable-que-no-existe.md`
- **Gate**: lint
- **Decisions**: El dueño se lee con `github.repository_owner`, que es el context de GitHub y siempre esta disponible; la variable `vars.OWNER` desaparece. El disparador suma `edited`, para que cambiar la rama base de un PR vuelva a armar el bot. El resto del workflow —esperar a `ci-summary`, aprobar como `github-actions[bot]`, activar el auto-merge con merge commit— se conserva: la aprobacion sigue siendo la red de seguridad por si la proteccion vuelve a pedir una revision, y el auto-merge es lo que hace que un PR verde aterrice solo.
- **Evidencia del cuarto criterio (medida el 2026-12-07)**: el bot dejó de
  morir en `startup_failure` **por una causa que no era esta**: GitHub
  bloquea `pull_request_target` en los repositorios públicos por
  defecto, y la anotación del run lo decía literal (*"GitHub restricts
  `pull_request_target` on public repositories by default"*). Con la
  política de eventos aplicada (propuesta x-e1ad74d9, id `25144`), el
  run de `auto-approve` **arrancó**: en el PR #366 el job terminó en
  `success` y dejó la revisión `github-actions APPROVED`, y el check
  *"aprobar y activar el auto-merge"* apareció en la lista de checks
  del PR. Ese PR se fusionó solo con el auto-merge que el propio bot
  activó.
  - El workflow que se ejecuta de verdad es el de la **rama por
    defecto** (`main`), no el de la base del PR: el log del run dice
    `Download action repository 'actions/github-script@v7'`, y `v7`
    solo existía en la copia de `main`. Por eso hacía falta además la
    promoción a `main` de la 0.4.0 (PR #380), que lleva la copia
    vigente con el guard que captura el refusal `is in unstable
    status`. Sin ese guard el bot aprobaba el PR y su paso de
    auto-merge moría en rojo.
- acceptance:
  - ".github/workflows/auto-approve.yml: el `if:` del job no menciona ninguna variable de repositorio y lee el dueno con `github.repository_owner`."
  - ".github/workflows/auto-approve.yml: el disparador incluye `edited`, de modo que cambiar la rama base de un PR vuelve a lanzar el bot."
  - ".github/workflows/auto-approve.yml: el workflow sigue unificado con `lint:workflows`, que sale 0."
  - "Un PR abierto del dueno produce un run de `auto-approve` que no termina en `startup_failure`, y el check del bot aparece en la lista de checks del PR."
- ledger: {"activeMs":409570,"agent":"minimax-m3","at":"2026-12-08T01:57:28.570Z","generation":1,"models":[{"model":"minimax-m3","role":"primary"}],"outcome":"accepted","phase":"implement","unit":"wip/minimax-m3/implement/x00147-S1-g1/auto-approve-restart","wallMs":409570}
- shipped-in: `cbb603600c55`
- review-state: in_review
- review-implementer: minimax-m3

## acceptance

- .github/workflows/auto-approve.yml: el `if:` del job no menciona ninguna variable de repositorio y lee el dueno con `github.repository_owner`.
- .github/workflows/auto-approve.yml: el disparador incluye `edited`, de modo que cambiar la rama base de un PR vuelve a lanzar el bot.
- .github/workflows/auto-approve.yml: el workflow sigue unificado con `lint:workflows`, que sale 0.
- Un PR abierto del dueno produce un run de `auto-approve` que no termina en `startup_failure`, y el check del bot aparece en la lista de checks del PR.

## Ledger
