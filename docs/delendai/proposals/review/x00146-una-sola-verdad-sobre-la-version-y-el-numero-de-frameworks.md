---
id: x00146
title: "Una sola verdad sobre la version y el numero de frameworks"
kind: fix
status: review
type: proposal
track: general
date: 2026-12-06
last-transition-id: 1cb15a22-abd5-4da8-a763-b4c6425d6148
last-correlation-id: 1cb15a22-abd5-4da8-a763-b4c6425d6148
last-transition-from: in-progress
last-transition-at: 2026-12-06T14:51:39.722Z
---

# x00146 — Una sola verdad sobre la version y el numero de frameworks

## goal

Que la version del producto y el numero de frameworks que soporta tengan una sola fuente, y que ningun documento ni manifiesto los contradiga.

## why

La auditoria del 2026-12-06 (seccion 3.7) encontro tres cifras distintas para los frameworks y dos para la version, y ninguna de ellas es la que dice la verdad:

- **Frameworks.** En disco hay 26 scanners (`packages/frameworks/scanners/*.scanner.ts` mas `packages/frameworks/laravel/laravel.scanner.ts`). La tabla generada de `docs/FRAMEWORKS.md` dice "25 frameworks". El `package.json` dice "across 21 frameworks". Tres cifras, y la del `package.json` es la que ve cualquiera que instale el paquete.
- **Version.** `package.json` y `packages/desktop/tauri.conf.json` dicen `0.3.0-alpha.1`. `packages/desktop/Cargo.toml` dice `1.0.0`, y su propio comentario afirma que "la version de la app es la del CLI que lleva dentro... Si se separan, la app y su sidecar dejan de hablar del mismo producto". O sea: el comentario dice una cosa y el valor dice otra.

La version de `Cargo.toml` es la que importa de verdad: el smoke del updater comprueba que el sidecar del instalador dice la misma version que la app. Con `1.0.0` frente a `0.3.0-alpha.1`, ese smoke compara dos productos distintos.

Lo que hace dano no es que las cifras esten desfasadas: es que esten **desfasadas de formas distintas**, sin ninguna regla que diga cual es la buena. Un gate que las comparara contra la fuente real las cerraria todas; sin el, cada documento nuevo puede volver a inventar la suya.

## non-goals

- No cambiar el numero de frameworks que el producto soporta de verdad: solo dejar de decir tres cifras distintas.
- No preparar ni publicar una release: la version sigue siendo la que es.
- No tocar el flujo de publicacion ni los scripts de release.

## slices

- global_gate: none

### S1 — Una sola fuente de verdad, comprobada por un gate
- **Status**: review
- **Files**: `docs/delendai/proposals/review/x00146-una-sola-verdad-sobre-la-version-y-el-numero-de-frameworks.md`, `package.json`, `packages/desktop/Cargo.toml`, `packages/desktop/tauri.conf.json`, `docs/FRAMEWORKS.md`, `scripts/gates/lint-product-metadata.script.ts`, `tests/scripts-gates/product-metadata.spec.ts`, `scripts/build/frameworks-table.script.ts`, `packages/contracts/constants/frameworks/framework-ids.constant.ts`
- **Gate**: lint
- **Decisions**: La version vive en `package.json` (`version`), y tanto `tauri.conf.json` como `Cargo.toml` la toman de ahi en lugar de repetirla. Para Rust no hay una forma de leer el `package.json` en el `Cargo.toml` sin un build script, asi que el camino barato y fiable es el contrario: un gate que comprueba que los tres coinciden y falla si divergen. La cifra de frameworks sale del catalogo (`FRAMEWORK_IDS`), que es la lista que el producto recorre de verdad: contar ficheros confunde un scanner que existe en disco con uno que el producto usa (hay 26 ficheros y 25 frameworks declarados, porque `graphql-embedded` no entra en el catalogo). El gate compara las tres cifras contra esa fuente. El gate vive junto a los demas (`scripts/gates/`) y comprueba las tres cosas: version unica, frameworks contados desde disco, y ninguna cifra escrita a mano que se contradiga.
- acceptance:
  - "scripts/gates/lint-product-metadata.script.ts: la version de package.json, tauri.conf.json y Cargo.toml es la misma, y el gate sale 0."
  - "scripts/gates/lint-product-metadata.script.ts: si una de las tres versiones cambia, el gate sale con codigo distinto de cero y dice cual de las tres se ha desviado."
  - "scripts/gates/lint-product-metadata.script.ts: la cifra de frameworks que dice el paquete y la que dice docs/FRAMEWORKS.md es la de los scanners en disco, y el gate sale 0."
  - "tests/scripts-gates/product-metadata.spec.ts: una version divergente en cualquiera de los tres manifiestos hace fallar el gate."
  - "tests/scripts-gates/product-metadata.spec.ts: una cifra de frameworks escrita a mano que no coincide con los scanners en disco hace fallar el gate."
- ledger: {"activeMs":120000,"agent":"minimax-m3.1-flash","at":"2026-12-06T14:51:37.867Z","generation":1,"models":[{"model":"minimax-m3.1-flash","role":"primary"}],"outcome":"accepted","phase":"create","unit":"wip/minimax-m3.1-flash/create/x00146-S1-g1/product-metadata","wallMs":3074867}
- shipped-in: `f46f95a6a0ae`
- review-state: in_review
- review-implementer: minimax-m3.1-flash

## acceptance

- scripts/gates/lint-product-metadata.script.ts: la version de package.json, tauri.conf.json y Cargo.toml es la misma, y el gate sale 0.
- scripts/gates/lint-product-metadata.script.ts: si una de las tres versiones cambia, el gate sale con codigo distinto de cero y dice cual de las tres se ha desviado.
- scripts/gates/lint-product-metadata.script.ts: la cifra de frameworks que dice el paquete y la que dice docs/FRAMEWORKS.md es la de los scanners en disco, y el gate sale 0.
- tests/scripts-gates/product-metadata.spec.ts: una version divergente en cualquiera de los tres manifiestos hace fallar el gate.
- tests/scripts-gates/product-metadata.spec.ts: una cifra de frameworks escrita a mano que no coincide con los scanners en disco hace fallar el gate.

## Ledger

Contributions to the proposal as a whole, one record per line.
