---
id: x00140
title: "Verificar la identidad de los entornos Postman antes de actualizarlos"
kind: fix
status: review
type: proposal
track: general
date: 2026-12-01
last-transition-id: 436ca007-7588-4f0f-b9ca-e1fdd3d4c847
last-correlation-id: 436ca007-7588-4f0f-b9ca-e1fdd3d4c847
last-transition-from: in-progress
last-transition-at: 2026-12-05T10:45:07.452Z
---

# x00140 — Verificar la identidad de los entornos Postman antes de actualizarlos

## goal

Impedir que una subida de Tanit reemplace las variables de un entorno Postman que pertenece a otro proyecto o se creó manualmente.

## why

S2 de a00022 limita la búsqueda al workspace seleccionado. Dentro del mismo workspace, el cliente todavía elige entornos por nombre. Los proyectos sin configuración suelen usar Local, Dev, Staging y Production. Una única coincidencia de nombre en otro proyecto basta para enviar un PUT que reemplaza todos los datos del entorno. La API de creación documenta un UID devuelto por Postman, sin garantizar que conserve el identificador local de Tanit. Referencia: https://learning.postman.com/api-docs/api-reference/environments/put-environment y https://learning.postman.com/api-docs/api-reference/environments/create-environment. Resolver el riesgo antes de certificar escrituras de Postman en la siguiente minor.

## non-goals

- Cambiar las exportaciones locales de entornos, sustituir el transporte Postman o migrar automáticamente entornos remotos existentes.

## slices

- global_gate: e2e

### S1 — Exigir una vinculación verificable y emitir diagnósticos compartidos
- **Status**: review
- **Files**: `packages/core/domain/postman-bindings.service.ts`, `packages/core/helpers/file-lock.helper.ts`, `packages/contracts/interfaces/runtime.d.ts`, `tests/core/postman-bindings.service.spec.ts`, `tests/helpers/fixtures.ts`, `packages/core/domain/postman-api.service.ts`, `packages/core/domain/postman-bindings.service.ts`, `packages/core/domain/push-artifacts.service.ts`, `packages/contracts/interfaces/core/domain.interface.ts`, `packages/contracts/interfaces/cli/push-outcome.interface.ts`, `packages/contracts/constants/core/application-api.constant.ts`, `packages/contracts/constants/core/postman-bindings.constant.ts`, `packages/core/application-api/push.handler.ts`, `packages/cli/commands/push.script.ts`, `tests/core/postman-api.service.spec.ts`, `tests/core/push-artifacts.service.spec.ts`, `tests/cli/remaining-command-branches.spec.ts`, `.gitignore`
- **Gate**: e2e
- **Decisions**: El entorno se reconoce por el id que Tanit deriva para el, igual que las colecciones; un nombre no autoriza una escritura. Segunda ronda (auditoria 2026-12-06, §3.4 y una carrera de pruebas): la copia de un ejemplo se reintenta cuando otro test esta generando en ese mismo ejemplo, porque el temporal que crea puede desaparecer entre el listado y la lectura.  la vinculacion se guardaba con un ciclo leer-modificar-escribir sin bloqueo entre procesos, asi que dos subidas simultaneas (el CLI y la web) perdian la vinculacion de una de las dos. Ahora el ciclo va bajo un bloqueo de fichero creado con `O_EXCL`, que el kernel hace atomico. Escribir sobre un entorno que ya existia exige un vinculo explicito (--environment-link=<nombre>=<uid>), comprobado contra el workspace antes de enviar nada. Como Postman no promete conservar el id que Tanit deriva al crear un entorno, el vinculo se recuerda por workspace en .tanit/postman-bindings.json (estado local, ignorado por git: un UID pertenece a una cuenta y a un workspace). Un vinculo recordado que ya no se cumple significa que el entorno se ha ido y se vuelve a crear; un vinculo que el usuario acaba de declarar es una afirmacion y se rechaza si no se cumple. La decision vive en el nucleo: el CLI, la web y el escritorio consumen la misma, y el CLI imprime el motivo y la accion.
- acceptance:
  - "Una coincidencia solo por nombre no autoriza una modificación aunque sea única. Las actualizaciones requieren una vinculación de proyecto, workspace y entorno con el UID remoto, validada dentro del workspace antes de escribir."
  - "Conservar creación y actualización de entornos gestionados, con una forma explícita de vincular los ya existentes. CLI, web y escritorio consumen la misma decisión del núcleo. El modo sin entornos continúa disponible."
  - "Simular en un mismo workspace dos backends con entorno Local y un entorno manual, incluyendo vínculos ausentes, UID rechazado, primera creación y actualización legítima. Las situaciones de identidad irresuelta deben abortar antes de escribir y la salida nunca expone las variables o credenciales remotas."
- shipped-in: `3dca8572b6d3`
- review-state: in_review
- review-implementer: minimax-m3.1-flash
- ledger: {"activeMs":881000,"agent":"minimax-m3.1-flash","at":"2026-12-05T10:45:05.956Z","generation":1,"models":[{"model":"minimax-m3.1-flash","role":"primary"}],"outcome":"accepted","phase":"implement","unit":"wip/minimax-m3.1-flash/implement/x00140-S1-g1/verify-postman-environment-identity","wallMs":25452956}
- ledger: {"activeMs":1404000,"agent":"minimax-m3.1-flash","at":"2026-12-06T16:21:19.955Z","generation":2,"models":[{"model":"minimax-m3.1-flash","role":"primary"}],"outcome":"accepted","phase":"implement","unit":"wip/minimax-m3.1-flash/implement/x00140-S1-g2/postman-bindings-concurrency","wallMs":7564955}

## acceptance

- Una coincidencia solo por nombre no autoriza una modificación aunque sea única. Las actualizaciones requieren una vinculación de proyecto, workspace y entorno con el UID remoto, validada dentro del workspace antes de escribir.
- Conservar creación y actualización de entornos gestionados, con una forma explícita de vincular los ya existentes. CLI, web y escritorio consumen la misma decisión del núcleo. El modo sin entornos continúa disponible.
- Simular en un mismo workspace dos backends con entorno Local y un entorno manual, incluyendo vínculos ausentes, UID rechazado, primera creación y actualización legítima. Las situaciones de identidad irresuelta deben abortar antes de escribir y la salida nunca expone las variables o credenciales remotas.
