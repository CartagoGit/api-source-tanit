---
id: x-6356d52e
title: "Los bugs que encontro la auditoria externa, verificados en el codigo"
kind: fix
status: in-progress
type: proposal
track: general
date: 2026-12-08
delendai-version: 0.4.7
createdAt: 2026-12-08T04:41:32.628Z
last-transition-id: e49f032c-7e4e-44a3-b807-947e5f8047a2
last-correlation-id: e49f032c-7e4e-44a3-b807-947e5f8047a2
last-transition-from: ready
last-transition-at: 2026-12-08T06:51:08.598Z
---

# x-6356d52e — Los bugs que encontro la auditoria externa, verificados en el codigo

## goal

Corregir los bugs que la auditoria externa del 2026-12-08 encontro y que estan verificados en el codigo: peticiones a Postman sin plazo, rutas mal resueltas bajo la raiz del sistema, arrays de OpenAPI que inventan el tipo de sus elementos, historial danado que se pierde en silencio y una documentacion que contradice al codigo.

## why

Auditoria externa del 2026-12-08 sobre el repo ya released (0.4.0). Trae seis hallazgos que no estaban en la lista de trabajo. **Verificados uno a uno contra el codigo antes de escribirlos aqui** (esta propuesta solo recoge los que se han reproducido o leido en el codigo): (1) `postman-api.service.ts:358` llama a `fetch` sin `AbortSignal` ni plazo: si la conexion se queda detenida, la peticion no vuelve; (2) `path-containment.helper.ts:48` recorta el nombre del camino con `current.slice(parent.length + 1)`, y con la raiz del sistema (`/`, longitud 1) **se come el primer caracter**: reproducido, `/a/b` se resolvia como `/b` y `/example` como `/xample`, o sea que la comprobacion de confinamiento se hacia sobre una ruta distinta de la real; (3) `openapi.exporter.ts:203` declara `items: { type: "string" }` para cualquier array sin evidencia del tipo de sus elementos, inventando el contrato; (4) `history-run.repository.ts:29` se come los `SyntaxError` sin decir nada, asi que una revision danada desaparece del historial en silencio; (5) el docblock de `readSourceText` dice que un fichero por encima del presupuesto lanza, pero la implementacion avisa y devuelve el texto vacio; (6) el escaneo emite avisos por archivo, pero no hay un resumen agregado de lo que no se pudo analizar. Los dos ultimos quedan fuera de esta propuesta: el (5) es un doc que se equivoca y el (6) es una mejora, no un fallo.

## non-goals

- No cambiar los contratos publicos del exportador OpenAPI mas alla del tipo de los elementos de un array.
- No anadir dependencias: los limites se resuelven con lo que ya hay.
- No rehacer el repositorio remoto de git: es otra propuesta y ya esta implementada en su parte de ramas.

## slices

- global_gate: none

### S1 — S1
- **Status**: pending
- **Files**: `packages/core/domain/postman-api.service.ts`, `packages/contracts/interfaces/core/postman.interface.ts`, `new:tests/core/postman-api.spec.ts`
- **Gate**: lint
- **Decisions**: El plazo se aplica en las dos fases: la conexion (con `AbortController` y un temporizador) y la lectura del cuerpo (con su propio plazo sobre el lector de la respuesta). El error de plazo tiene codigo propio, distinto del de red y del de cancelacion, para que quien lo llama sepa si debe reintentar o si la peticion se cancelo a proposito. El `fetch` sigue siendo inyectable (`fetchImpl`), asi que el test no necesita red.
- acceptance:
  - "tests/core/postman-api.spec.ts: una peticion que no responde se cancela sola y devuelve un error de plazo, con su propio codigo."
  - "tests/core/postman-api.spec.ts: el error de plazo se distingue del error de red y del de cancelacion."
  - "tests/core/postman-api.spec.ts: la lectura del cuerpo de la respuesta tambien esta acotada."

### S2 — S2
- **Status**: pending
- **Files**: `packages/core/helpers/path-containment.helper.ts`, `new:tests/core/path-containment.spec.ts`
- **Gate**: lint
- **Decisions**: El recorte del nombre se hace con `basename(current)` en vez de `current.slice(parent.length + 1)`, que con la raiz del sistema (`/`, de longitud 1) se come el primer caracter: `/ package /a/b` se resolvia como `/b`. Es un fallo de seguridad, no un detalle: la comprobacion de confinamiento se hacia sobre una ruta distinta de la real, y una ruta real fuera de la raiz podia pasar el filtro porque su version recortada si estaba dentro. Se prueban las raices POSIX y las de Windows, porque el repositorio trabaja en los dos.
- acceptance:
  - "tests/core/path-containment.spec.ts: una ruta que no existe bajo la raiz del sistema se resuelve a si misma y no pierde su primer caracter."
  - "tests/core/path-containment.spec.ts: una ruta real fuera de la raiz se declara fuera, y una dentro se declara dentro."
  - "tests/core/path-containment.spec.ts: el helper distingue las raices POSIX y las de Windows."
- ledger: {"activeMs":0,"agent":"minimax-m3.1-flash","at":"2026-12-08T16:27:23.246Z","generation":2,"models":[{"model":"minimax-m3","role":"primary"}],"outcome":"accepted","phase":"implement","unit":"wip/minimax-m3.1-flash/implement/x-6356d52e-S2-g2/los-bugs-que-encontro-la-auditoria-externa","wallMs":1545246}

### S3 — S3
- **Status**: pending
- **Files**: `packages/core/exporters/openapi.exporter.ts`, `new:tests/core/openapi-exporter.spec.ts`
- **Gate**: lint
- **Decisions**: El camino simplificado (`fieldSchema`) declaraba `items: { type: "string" }` para cualquier array, sin evidencia: un array de numeros se documentaba como array de cadenas, es decir, se inventaba un contrato. El tipo del elemento sale del grafo de esquemas cuando se conoce, y cuando no se conoce el `items` va vacio, que en OpenAPI significa "sin restriction", no "cadenas". El camino que ya usaba el grafo (`emitChild`) no se toca.
- acceptance:
  - "tests/core/openapi-exporter.spec.ts: un array cuyos elementos son de tipo conocido se exporta con ese tipo, no con `string`."
  - "tests/core/openapi-exporter.spec.ts: un array sin evidencia sobre el tipo de sus elementos no declara un tipo inventado."
  - "tests/core/openapi-exporter.spec.ts: el camino que ya sabia el tipo real (el grafo de esquemas) sigue declarandolo."
- ledger: {"activeMs":618466,"agent":"minimax-m3.1-flash","at":"2026-12-08T08:27:20.466Z","generation":1,"models":[{"model":"minimax-m3","role":"primary"}],"outcome":"accepted","phase":"implement","unit":"wip/minimax-m3.1-flash/implement/x-6356d52e-S3-g1/openapi-array-items","wallMs":8238466}

### S4 — S4
- **Status**: pending
- **Files**: `packages/core/session/history-run.repository.ts`, `new:tests/core/project-history.spec.ts`
- **Gate**: lint
- **Decisions**: `storedHistoryRuns` se come los `SyntaxError` sin decir nada: una revision danada desaparece del historial y quien mira no puede saber que existia. Se conserva la recuperacion parcial (el resto del historial se lee) pero el fichero danado se **informa**, con el mismo mecanismo de avisos que ya usa el escaneo.
- acceptance:
  - "tests/core/project-history.spec.ts: una revision cuyo JSON esta danado no desaparece en silencio: el historial la salta y lo dice."
  - "tests/core/project-history.spec.ts: las revisiones sanas se siguen leyendo igual que antes."

### S5 — S5
- **Status**: pending
- **Files**: `packages/core/helpers/read-bounded-text.helper.ts`, `new:tests/core/read-bounded-text.spec.ts`
- **Gate**: lint
- **Decisions**: El docblock de `readSourceText` decia que un fichero por encima del presupuesto lanza, exactamente como `readBoundedText`, pero la implementacion real **no lanza**: avisa y devuelve el texto vacio. El comportamiento es el correcto (un salto silencioso tambien se lee como "ese fichero no declara endpoints", que es otra cosa y es falsa); lo que estaba mal era el contrato escrito. Se corrige el doc para que case con el codigo, y el test ata las dos cosas para que no vuelvan a divergir.
- acceptance:
  - "tests/core/read-bounded-text.spec.ts: un fichero que no cabe en el presupuesto devuelve el texto vacio y avisa, en vez de lanzar."
  - "tests/core/read-bounded-text.spec.ts: el documento del helper dice lo que hace, y el test lo comprueba contra el comportamiento real."

## acceptance

- tests/core/postman-api.spec.ts: una peticion que no responde se cancela sola y devuelve un error de plazo, con su propio codigo.
- tests/core/postman-api.spec.ts: el error de plazo se distingue del error de red y del de cancelacion.
- tests/core/postman-api.spec.ts: la lectura del cuerpo de la respuesta tambien esta acotada.
- tests/core/path-containment.spec.ts: una ruta que no existe bajo la raiz del sistema se resuelve a si misma y no pierde su primer caracter.
- tests/core/path-containment.spec.ts: una ruta real fuera de la raiz se declara fuera, y una dentro se declara dentro.
- tests/core/path-containment.spec.ts: el helper distingue las raices POSIX y las de Windows.
- tests/core/openapi-exporter.spec.ts: un array cuyos elementos son de tipo conocido se exporta con ese tipo, no con `string`.
- tests/core/openapi-exporter.spec.ts: un array sin evidencia sobre el tipo de sus elementos no declara un tipo inventado.
- tests/core/openapi-exporter.spec.ts: el camino que ya sabia el tipo real (el grafo de esquemas) sigue declarandolo.
- tests/core/project-history.spec.ts: una revision cuyo JSON esta danado no desaparece en silencio: el historial la salta y lo dice.
- tests/core/project-history.spec.ts: las revisiones sanas se siguen leyendo igual que antes.
- tests/core/read-bounded-text.spec.ts: un fichero que no cabe en el presupuesto devuelve el texto vacio y avisa, en vez de lanzar.
- tests/core/read-bounded-text.spec.ts: el documento del helper dice lo que hace, y el test lo comprueba contra el comportamiento real.

## Ledger

Contributions to the proposal as a whole, one record per line.
- ledger: {"activeMs":24000,"agent":"minimax-m3.1-flash","at":"2026-12-08T04:41:39.084Z","generation":1,"models":[{"model":"minimax-m3.1-flash","role":"primary"}],"outcome":"accepted","phase":"create","unit":"wip/minimax-m3.1-flash/create/x-6356d52e-all-g1/audit-bugs","wallMs":24000}
