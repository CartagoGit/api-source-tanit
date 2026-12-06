---
id: x00145
title: "El escaner no se sale del proyecto, no se atraganta con un archivo enorme y se cancela de verdad"
kind: fix
status: review
type: proposal
track: general
date: 2026-12-05
delendai-version: 0.3.0
createdAt: 2026-12-05T17:07:19.908Z
last-transition-id: b2a55b80-577e-42a2-b7cf-4a0334e63db1
last-correlation-id: b2a55b80-577e-42a2-b7cf-4a0334e63db1
last-transition-from: in-progress
last-transition-at: 2026-12-05T18:52:04.359Z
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

### S1 — El escaneo se queda dentro, no se atraganta y se cancela
- **Status**: review
- **Files**: - **Files**: `packages/core/discovery/service-declarations.helper.ts`, `packages/core/discovery/project-technology.service.ts`, `packages/core/adapters/parsed-route-to-spec.adapter.ts`, `packages/core/helpers/read-bounded-text.helper.ts`, `tests/core/read-bounded-text.helper.spec.ts`, `packages/contracts/interfaces/core/service-declarations.interface.ts`, `packages/core/discovery/generation.pipeline.ts`, `packages/contracts/constants/core/runtime-limits.constant.ts`, `tests/core/service-declarations.helper.spec.ts`,
- **Gate**: type
- **Decisions**: Los tres defectos se corrigen en un slice porque comparten el recorrido: el presupuesto se aplica donde el recorrido lee y la senal se comprueba en el mismo bucle. Un enlace se sigue solo si su destino esta dentro de la raiz que se esta recorriendo, comparando la ruta ya resuelta por segmentos — la comprobacion que ya hace `ensureInside` y que este recorrido no usaba. El limite de tamano (2 MiB por archivo) se aplica al leer: el escaner puede encontrar un archivo grande pero no lo lee, y la advertencia dice cuanto pesaba y cual era el limite. La senal de aborto baja desde `openSession` hasta el recorrido, que la comprueba antes de cada carpeta y de cada archivo, de modo que cancelar detiene el trabajo en el momento y no al final. La senal y los avisos viajan en un contexto de escaneo (`AsyncLocalStorage`), no en argumentos: los veintiseis scanners llaman al recorrido sin opciones, y sin ese contexto no recibirian ni la cancelacion ni el aviso de un archivo demasiado grande. La cancelacion es compartida: el escaneo para cuando **todos** los llamantes se han ido, porque cancelar uno no puede tumbar el escaneo que otro espera. Segunda ronda (auditoria 2026-12-06, §3.1, §3.2 y §3.4): el `catch` del enlace simbolico se traga la cancelacion y el recorrido puede terminar con exito en vez de abortar — ahora la cancelacion se relanza; `cancelSessionOpening()` solo borraba la entrada del registro, asi que el escaneo seguia trabajando — ahora el escaneo tiene un abortador propio, independiente de las senales de sus consumidores; y cuatro lecturas de codigo fuente se hacian sin presupuesto (`file-cache`, `ast-cache`, `read-files` y `client-consumption`) — ahora pasan por un lector acotado que ademas avisa cuando un fichero no cabe. Al confines el recorrido, una plantilla de Angular que apunta fuera del proyecto deja de llegar al scanner: el aviso que antes daba el scanner pasa a darle el propio scanner, que la declara no usable en vez de callarse. Ronda 3: el pipeline ya no concatena los ficheros del servicio para buscar su base URL y su esquema de autenticacion —los leia todos y se quedaba con el texto entero en memoria (mil ficheros de 512 KiB son 500 MiB para leer dos declaraciones que estan en un manifiesto cerca de la raiz)—: los busca fichero a fichero, se detiene en cuanto tiene las dos y tiene un presupuesto por servicio (`MAX_SCAN_BYTES_PER_SERVICE`) que avisa cuando se agota. El primer hallazgo sigue ganando, que es el mismo fichero y en el mismo orden.
- acceptance:
  - ""tests/core/fs-walk.helper.spec.ts: un enlace a un directorio de fuera de la raiz no aporta ningun archivo al resultado.""
  - ""tests/core/fs-walk.helper.spec.ts: un enlace a un directorio de dentro de la raiz si aporta sus archivos.""
  - ""tests/core/fs-walk.helper.spec.ts: un enlace roto se ignora, como hasta ahora.""
  - ""tests/core/fs-walk.helper.spec.ts: un archivo por encima del presupuesto no se lee, y la advertencia dice el limite y su tamano.""
  - ""tests/core/session/session-lifecycle.spec.ts: un escaneo cancelado se detiene antes de terminar y no publica un resultado.""
  - ""tests/core/session/session-lifecycle.spec.ts: un escaneo que no se cancela recorre lo mismo que antes.""
  - ""tests/core/session/session-lifecycle.spec.ts: cancelar una sesion compartida por dos llamadas no cancela el escaneo mientras la otra llamada siga viva.""
- shipped-in: `f6ac540c6425`
- review-state: in_review
- review-implementer: minimax-m3.1-flash
- ledger: {"activeMs":0,"agent":"minimax-m3.1-flash","at":"2026-12-06T03:20:04.850Z","generation":1,"models":[{"model":"minimax-m3.1-flash","role":"primary"}],"outcome":"accepted","phase":"implement","unit":"wip/minimax-m3.1-flash/implement/x00145-S1-g1/scanner-hardening","wallMs":2281850}
- ledger: {"activeMs":632000,"agent":"minimax-m3.1-flash","at":"2026-12-06T15:02:17.364Z","generation":2,"models":[{"model":"minimax-m3.1-flash","role":"primary"}],"outcome":"accepted","phase":"implement","unit":"wip/minimax-m3.1-flash/implement/x00145-S1-g2/scanner-hardening-round2","wallMs":4799364}
- ledger: {"activeMs":897089,"agent":"minimax-m3.1-flash","at":"2026-12-06T19:10:30.089Z","generation":3,"models":[{"model":"minimax-m3.1-flash","role":"primary"}],"outcome":"accepted","phase":"implement","unit":"wip/minimax-m3.1-flash/implement/x00145-S1-g3/scan-global-budget","wallMs":8282000}

## acceptance

- tests/core/fs-walk.helper.spec.ts: un enlace a un directorio de fuera de la raiz no aporta ningun archivo al resultado.
- tests/core/fs-walk.helper.spec.ts: un enlace a un directorio de dentro de la raiz si aporta sus archivos.
- tests/core/fs-walk.helper.spec.ts: un enlace roto se ignora, como hasta ahora.
- tests/core/fs-walk.helper.spec.ts: un archivo por encima del presupuesto no se lee, y la advertencia dice el limite y su tamano.
- tests/core/session/session-lifecycle.spec.ts: un escaneo cancelado se detiene antes de terminar y no publica un resultado.
- tests/core/session/session-lifecycle.spec.ts: un escaneo que no se cancela recorre lo mismo que antes.
- tests/core/session/session-lifecycle.spec.ts: cancelar una sesion compartida por dos llamadas no cancela el escaneo mientras la otra siga viva.

## Ledger

Contributions to the proposal as a whole, one record per line.
- ledger: {"activeMs":989142,"agent":"minimax-m3.1-flash","at":"2026-12-05T17:07:25.626Z","generation":1,"models":[{"model":"minimax-m3.1-flash","role":"primary"}],"outcome":"accepted","phase":"create","unit":"wip/minimax-m3.1-flash/create/x00145-all-g1/scanner-hardening","wallMs":5682000}
