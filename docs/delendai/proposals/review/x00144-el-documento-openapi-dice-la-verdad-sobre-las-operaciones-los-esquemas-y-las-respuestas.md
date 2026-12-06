---
id: x00144
title: "El documento OpenAPI dice la verdad sobre las operaciones, los esquemas y las respuestas"
kind: fix
status: review
type: proposal
track: general
date: 2026-12-05
delendai-version: 0.3.0
createdAt: 2026-12-05T17:05:14.666Z
last-transition-id: bb161139-7038-473b-bb34-4fe4a8882556
last-correlation-id: bb161139-7038-473b-bb34-4fe4a8882556
last-transition-from: in-progress
last-transition-at: 2026-12-05T18:06:38.048Z
---

# x00144 — El documento OpenAPI dice la verdad sobre las operaciones, los esquemas y las respuestas

## goal

Que el documento OpenAPI que exporta Tanit no afirme nada que no haya observado: que cada operacion tenga su identificador propio, que dos esquemas con el mismo nombre no se pisen, que una tupla declare su longitud, que una union acepte "al menos uno" y que una respuesta no inferida no se presente como un 200.

## why

La auditoria externa de 2026-12 encontro cinco defectos de fidelidad en el exportador de OpenAPI, y los cinco se reproducen hoy.

Identificadores de operacion repetidos: buildOperation construye el operationId con el metodo y la ruta normalizada, asi que dos rutas distintas que se normalizan igual (/a-b y /a_b) producen el mismo identificador. Medido: dos operationId "getAB" en el mismo documento, y la especificacion exige que sean unicos.

Esquemas con el mismo nombre que se pisen: emitSchemaGraph registra cada esquema por su nombre, asi que dos User distintos (email e iban) se escriben en la misma clave y el segundo borra al primero. Medido: en components.schemas solo queda el User con iban; el email desaparece y el $ref del primero pasa a apuntar a la forma del segundo.

La longitud de una tupla se pierde: una tupla se emite como {type: "array", prefixItems: [...]} y nada mas. Sin minItems ni maxItems, el documento describe un array de cualquier longitud. Medido: {"type":"array","prefixItems":[...]}.

Una union se emite como oneOf: oneOf significa "exactamente uno encaja" y una union significa "al menos uno". Con oneOf, un valor que encaja en dos alternativas hace el documento incorrecto. Medido: {"oneOf":[{"type":"string"},{"type":"number"}]}.

Un 200 que nadie ha visto: cuando no hay inferencia, el exportador emite responses {"200": {description: "OK"}}. Medido: {"200":{"description":"OK"}} para un endpoint sin respuestas inferidas.

Los cinco son el mismo fallo de fondo: el documento afirma mas de lo que ha observado, y un documento OpenAPI se consume como una verdad.

## non-goals

- No cambiar el formato de los esquemas que hoy son correctos: los escalares, los objetos, los arrays, las referencias, los nullable y las intersecciones se emiten como deben.
- No cambiar el Postman ni el resto de exportadores: los cinco defectos son del documento OpenAPI.
- No inferir respuestas donde no las hay: el problema es afirmar un 200 sin observacion, no la falta de inferencia.

## slices

- global_gate: none

### S1 — S1
- **Status**: review
- **Files**: `packages/core/exporters/openapi.exporter.ts`, `tests/core/exporters/openapi.spec.ts`, `tests/core/exporters.spec.ts`, `tests/frameworks/response-inferrers-wiring.spec.ts`, `scripts/gates/lint-proposals.script.ts`, `tests/cli/lint-proposals.spec.ts`, `docs/delendai/proposals/review/x00144-el-documento-openapi-dice-la-verdad-sobre-las-operaciones-los-esquemas-y-las-respuestas.md`
- **Gate**: none
- **Decisions**: Los cinco defectos se corrigen en el mismo fichero, asi que son un slice: los ficheros de un slice son disjuntos de los de los demas. El identificador de una operacion lleva un sufijo derivado de su propia ruta cuando dos rutas se normalizan igual, para que no cambie al insertar otra operacion delante: el sufijo es una huella estable de la ruta, no un contador. Un nombre de esquema ocupado por otra forma no se reutiliza: el nombre se asigna por **forma**, no por nombre, de modo que dos `User` con el mismo cuerpo comparten componente y dos `User` con distinto cuerpo reciben nombres distintos (`User`, `User2`) y cada $ref apunta al suyo. Una tupla sale con minItems y maxItems iguales al numero de posiciones. Una union sale con anyOf. Un endpoint sin respuestas inferidas sale con default, que es la unica forma que OpenAPI 3.1 ofrece para decir que no se ha observado ninguna. La nulabilidad no cambia: sigue siendo `oneOf: [forma, null]`, y la forma de una union es ahora `anyOf`. La nulabilidad de un `enum` **crece con el tipo**: si el tipo admite `null` y la enumeracion no, el esquema se contradiria a si mismo —el tipo lo acepta y la enumeracion lo rechaza— asi que `null` se anade a la enumeracion (auditoria 2026-12-06, §7). Segunda ronda (auditoria 2026-12-06, §2.1 y §2.2): el asignador de nombres llevaba un registro **por base**, de modo que un `User` (email), otro `User` (iban) y un `User2` real (address) acababan con el segundo y el tercero en el mismo componente. Ahora lleva un registro global de nombres entregados, asi que el `User2` real recibe el nombre que le queda libre. Y las referencias se escribian por dos caminos —uno con el nombre asignado y otro con el original—, de modo que una referencia dentro de una union apuntaba al esquema equivocado tras un renombrado. Ahora hay un unico helper (`schemaRef`) que escribe el `$ref`. Este slice toca un documento de propuesta, y eso arrastra el lint de propuestas a la prueba: el lint preguntaba a git dos veces por cada SHA (unos 450 procesos con 223 propuestas cerradas) y tardaba mas de 30 s en la suite completa, lo que tumbaba la prueba por tiempo. Ahora pregunta una vez (`git rev-list HEAD`) y tarda 0,3 s; la prueba, ademas, lleva un margen explicito, porque su duracion depende de la maquina y no del codigo. Los dos tests que fijaban el `200` inventado se actualizan al `default` que dice la verdad.
- acceptance:
  - "tests/core/exporters/openapi.spec.ts: un caso con dos endpoints cuyas rutas se normalizan igual (/a-b y /a_b) sale con operationId distintos."
  - "tests/core/exporters/openapi.spec.ts: un caso con un endpoint de ruta normal comprueba que su operationId no cambia."
  - "tests/core/exporters/openapi.spec.ts: un caso con dos esquemas distintos del mismo nombre sale con los dos en components.schemas y cada $ref apunta al suyo."
  - "tests/core/exporters/openapi.spec.ts: un caso con dos User de distinto cuerpo comprueba que ninguno pierde sus propiedades."
  - "tests/core/exporters/openapi.spec.ts: un caso con una tupla de dos posiciones sale con minItems 2 y maxItems 2."
  - "tests/core/exporters/openapi.spec.ts: un caso con una union sale con anyOf y una interseccion con allOf."
  - "tests/core/exporters/openapi.spec.ts: un caso sin respuestas inferidas sale sin responses.200."
- shipped-in: `5a063b477395`
- review-state: in_review
- review-implementer: minimax-m3.1-flash
- ledger: {"activeMs":80000,"agent":"minimax-m3.1-flash","at":"2026-12-06T05:31:15.738Z","generation":1,"models":[{"model":"gpt-6.1-sol","role":"primary"}],"outcome":"accepted","phase":"implement","unit":"wip/minimax-m3.1-flash/implement/x00144-S1-g1/openapi-fidelity","wallMs":9543738}
- ledger: {"activeMs":47000,"agent":"minimax-m3.1-flash","at":"2026-12-06T21:48:21.705Z","generation":2,"models":[{"model":"minimax-m3.1-flash","role":"primary"}],"outcome":"accepted","phase":"implement","unit":"wip/minimax-m3.1-flash/implement/x00144-S1-g2/nullable-enum","wallMs":4958705}
- ledger: {"activeMs":67000,"agent":"minimax-m3.1-flash","at":"2026-12-06T14:31:27.630Z","generation":2,"models":[{"model":"minimax-m3.1-flash","role":"primary"}],"outcome":"accepted","phase":"implement","unit":"wip/minimax-m3.1-flash/implement/x00144-S1-g2/openapi-fidelity-round2","wallMs":2959630}

## acceptance

- tests/core/exporters/openapi.spec.ts: un caso con dos endpoints cuyas rutas se normalizan igual (/a-b y /a_b) sale con operationId distintos.
- tests/core/exporters/openapi.spec.ts: un caso con un endpoint de ruta normal comprueba que su operationId no cambia.
- tests/core/exporters/openapi.spec.ts: un caso con dos esquemas distintos del mismo nombre sale con los dos en components.schemas y cada $ref apunta al suyo.
- tests/core/exporters/openapi.spec.ts: un caso con dos User de distinto cuerpo comprueba que ninguno pierde sus propiedades.
- tests/core/exporters/openapi.spec.ts: un caso con una tupla de dos posiciones sale con minItems 2 y maxItems 2.
- tests/core/exporters/openapi.spec.ts: un caso con una union sale con anyOf y una interseccion con allOf.
- tests/core/exporters/openapi.spec.ts: un caso sin respuestas inferidas sale sin responses.200.

## Ledger

Contributions to the proposal as a whole, one record per line.
- ledger: {"activeMs":256110,"agent":"minimax-m3.1-flash","at":"2026-12-05T17:05:23.110Z","generation":1,"models":[{"model":"minimax-m3.1-flash","role":"primary"}],"outcome":"accepted","phase":"create","unit":"wip/minimax-m3.1-flash/create/x00144-all-g1/openapi-fidelity","wallMs":3419000}
