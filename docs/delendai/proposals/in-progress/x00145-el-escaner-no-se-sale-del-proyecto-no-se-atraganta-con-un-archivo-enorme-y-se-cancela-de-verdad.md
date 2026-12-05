---
id: x00145
title: "El escaner no se sale del proyecto, no se atraganta con un archivo enorme y se cancela de verdad"
kind: fix
status: in-progress
type: proposal
track: general
date: 2026-12-05
delendai-version: 0.3.0
createdAt: 2026-12-05T17:07:19.908Z
last-transition-id: 412c8fee-b921-451f-88a7-e0ebb2defe64
last-correlation-id: 412c8fee-b921-451f-88a7-e0ebb2defe64
last-transition-from: ready
last-transition-at: 2026-12-05T17:43:42.320Z
---

# x00145 — El escaner no se sale del proyecto, no se atraganta con un archivo enorme y se cancela de verdad

## goal

Que el escaneo de un proyecto se quede dentro del proyecto, que un archivo enorme no se lea entero en memoria y que cancelar un escaneo lo detenga de verdad.

## why

La auditoria externa de 2026-12 encontro tres defectos en como el escaner recorre y lee el codigo. Los tres se reproducen hoy.

Un enlace simbolico saca el escaneo del proyecto: collectFiles (packages/core/helpers/fs-walk.helper.ts) sigue los enlaces —resuelve el destino con realpath y, si es un directorio, lo recorre— pero devuelve la ruta del enlace, no la ruta real. Medido: con un enlace proyecto/escape -> fuera/ y un archivo fuera/secret.ts, el escaner devuelve proyecto/escape/secret.ts: una ruta que parece estar dentro y cuyo contenido esta fuera. El repositorio ya tiene la pieza que falta: ensureInside (packages/core/helpers/path-containment.helper.ts) resuelve los enlaces antes de comparar y compara por segmentos, no por prefijo de cadena. El recorrido no la usa.

No hay presupuesto de tamano de archivo: los escaneres leen el archivo entero (readFile(file, "utf8")) sin mirar cuanto pesa, y en generation.pipeline.ts:454 se concatenan todos los archivos del proyecto en una sola cadena. Un archivo generado de 200 MB se carga entero y se duplica al concatenarlo. El repositorio ya tiene el patron: readBoundedText y MAX_METADATA_BYTES en technology-version.helper.ts. El recorrido de codigo no lo usa.

Cancelar no cancela: openSession (packages/core/session/project-session.service.ts:308) acepta una AbortSignal y la comprueba antes de empezar el escaneo y despues de terminarla (lineas 326, 333 y 338). El escaneo en si —generateCollections(key, generationOptions) (linea 331)— no recibe la senal: generation.pipeline.ts no tiene ningun parametro signal. Cancelar mientras se escanea no detiene el escaneo: sigue hasta el final, consume la CPU y la memoria enteras, y el resultado se tira a la basura al final.

## non-goals

- No cambiar que se escanea ni que se publica: el alcance es donde se lee, cuanto se lee y hasta cuando.
- No borrar los enlaces simbolicos del escaneo: un enlace a codigo dentro del proyecto es legitimo y se sigue siguiendo.
- No cambiar el comportamiento de ensureInside: ya resuelve enlaces y compara por segmentos; lo que falta es que el recorrido lo use.

## slices

- global_gate: none

### S1 — S1
- **Status**: pending
- **Files**: `packages/core/helpers/fs-walk.helper.ts`, `tests/core/fs-walk.helper.spec.ts`, `docs/delendai/proposals/in-progress/x00145-el-escaner-no-se-sale-del-proyecto-no-se-atraganta-con-un-archivo-enorme-y-se-cancela-de-verdad.md`
- **Gate**: none
- **Decisions**: Un enlace se sigue solo si su destino esta dentro de la raiz que se esta recorriendo. La comparacion se hace sobre la ruta ya resuelta —el realpath que el recorrido ya calcula— y por segmentos, no por prefijo de cadena: la comprobacion que ya hace ensureInside y que el repositorio aprendio a proposito. Un enlace que apunta fuera no se sigue y no es un error: es una decision de alcance, y el escaneo sigue con el resto del proyecto.
- acceptance:
  - "tests/core/fs-walk.helper.spec.ts: un enlace a un directorio de fuera de la raiz no aporta ningun archivo al resultado."
  - "tests/core/fs-walk.helper.spec.ts: un enlace a un directorio de dentro de la raiz si aporta sus archivos."
  - "tests/core/fs-walk.helper.spec.ts: un enlace roto se ignora, como hasta ahora."

### S2 — S2
- **Status**: pending
- **Files**: `packages/core/session/project-session.service.ts`, `packages/core/discovery/generation.pipeline.ts`, `packages/core/helpers/read-bounded-text.helper.ts`, `tests/core/session/session-lifecycle.spec.ts`, `docs/delendai/proposals/in-progress/x00145-el-escaner-no-se-sale-del-proyecto-no-se-atraganta-con-un-archivo-enorme-y-se-cancela-de-verdad.md`
- **Gate**: none
- **Decisions**: La senal de aborto baja hasta el trabajo: openSession la pasa al escaneo, el escaneo la pasa al recorrido, y el recorrido la comprueba antes de cada carpeta y antes de cada archivo. Cancelar una sesion deja de consumir CPU en el momento de cancelar, no al final del escaneo. El presupuesto de tamano es un numero del repositorio, en un contrato, y se aplica al leer. El limite es de 2 MiB por archivo: por encima de eso un fichero ya no es codigo que Tanit pueda resumir, y leerlo entero es leerlo dos veces (una en el disco, otra en la cadena que se concatena): el escaner puede encontrar un archivo grande pero no lo lee, y la advertencia dice cuanto pesaba y cual era el limite.
- acceptance:
  - "tests/core/session/session-lifecycle.spec.ts: un escaneo cancelado se detiene antes de terminar y no publica un resultado."
  - "tests/core/session/session-lifecycle.spec.ts: un escaneo que no se cancela recorre lo mismo que antes."
  - "tests/core/session/session-lifecycle.spec.ts: un archivo por encima del presupuesto no se lee y el escaneo sigue con los demas."

## acceptance

- tests/core/fs-walk.helper.spec.ts: un enlace a un directorio de fuera de la raiz no aporta ningun archivo al resultado.
- tests/core/fs-walk.helper.spec.ts: un enlace a un directorio de dentro de la raiz si aporta sus archivos.
- tests/core/fs-walk.helper.spec.ts: un enlace roto se ignora, como hasta ahora.
- tests/core/session/session-lifecycle.spec.ts: un escaneo cancelado se detiene antes de terminar y no publica un resultado.
- tests/core/session/session-lifecycle.spec.ts: un escaneo que no se cancela recorre lo mismo que antes.
- tests/core/session/session-lifecycle.spec.ts: un archivo por encima del presupuesto no se lee y el escaneo sigue con los demas.

## Ledger

Contributions to the proposal as a whole, one record per line.
- ledger: {"agent":"minimax-m3.1-flash","at":"2026-12-05T17:07:25.626Z","generation":1,"models":[{"model":"minimax-m3.1-flash","role":"primary"}],"phase":"create","unit":"wip/minimax-m3.1-flash/create/x00145-all-g1/scanner-hardening"}
