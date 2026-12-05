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
- **Status**: pending
- **Files**: `packages/core/domain/postman-api.service.ts`, `packages/core/domain/postman-bindings.service.ts`, `packages/core/domain/push-artifacts.service.ts`, `packages/contracts/interfaces/core/domain.interface.ts`, `packages/contracts/interfaces/cli/push-outcome.interface.ts`, `packages/contracts/constants/core/application-api.constant.ts`, `packages/contracts/constants/core/postman-bindings.constant.ts`, `packages/core/application-api/push.handler.ts`, `packages/cli/commands/push.script.ts`, `tests/core/postman-api.service.spec.ts`, `tests/cli/remaining-command-branches.spec.ts`, `.gitignore`
- **Gate**: e2e
- **Decisions**: El entorno se reconoce por el id que Tanit deriva para el, igual que las colecciones; un nombre no autoriza una escritura. Escribir sobre un entorno que ya existia exige un vinculo explicito (--environment-link=<nombre>=<uid>), comprobado contra el workspace antes de enviar nada. Como Postman no promete conservar el id que Tanit deriva al crear un entorno, el vinculo se recuerda por workspace en .tanit/postman-bindings.json (estado local, ignorado por git: un UID pertenece a una cuenta y a un workspace). Un vinculo recordado que ya no se cumple significa que el entorno se ha ido y se vuelve a crear; un vinculo que el usuario acaba de declarar es una afirmacion y se rechaza si no se cumple. La decision vive en el nucleo: el CLI, la web y el escritorio consumen la misma, y el CLI imprime el motivo y la accion.
- acceptance:
  - "Una coincidencia solo por nombre no autoriza una modificación aunque sea única. Las actualizaciones requieren una vinculación de proyecto, workspace y entorno con el UID remoto, validada dentro del workspace antes de escribir."
  - "Conservar creación y actualización de entornos gestionados, con una forma explícita de vincular los ya existentes. CLI, web y escritorio consumen la misma decisión del núcleo. El modo sin entornos continúa disponible."
  - "Simular en un mismo workspace dos backends con entorno Local y un entorno manual, incluyendo vínculos ausentes, UID rechazado, primera creación y actualización legítima. Las situaciones de identidad irresuelta deben abortar antes de escribir y la salida nunca expone las variables o credenciales remotas."
- ledger: {"activeMs":881000,"agent":"minimax-m3.1-flash","at":"2026-12-05T10:45:05.956Z","generation":1,"models":[{"model":"minimax-m3.1-flash","role":"primary"}],"outcome":"accepted","phase":"implement","unit":"wip/minimax-m3.1-flash/implement/x00140-S1-g1/verify-postman-environment-identity","wallMs":25452956}
- shipped-in: `6024db70ba0c`
- review-state: changes_requested
- review-implementer: minimax-m3.1-flash
- review-reviewer: minimax-m3
- review-log: requested_changes by minimax-m3 — Bloqueante 1 (postman-api.service.ts, linkedEnvironment): un entorno RENOMBRADO en Postman deja al proyecto sin poder actualizarlo nunca, y el remedio que el mensaje ofrece es falso. La rama de "nombre distinto" lanza 409 sin la indulgencia que si tiene la rama "no encontrado" (que devuelve null y recrea). Con el vinculo recordado -> 409 "The environment bound to \"Local\" is called \"Manual\" in Postman."; con un vinculo DECLARADO y el UID correcto -> el mismo 409, y el mensaje dice "Check the UID" cuando el UID es correcto. La unica salida es borrar a mano el fichero de bindings. Esto contradice la decision de la propia propuesta (un vinculo recordado que ya no se cumple significa que el entorno se ha ido y se vuelve a crear) y deja sin poder actualizar los entornos gestionados. Arreglo minimo: el vinculo RECORDADO con nombre distinto se trata como "se ha ido" (null -> recrear); el vinculo DECLARado con nombre distinto se resuelve por UID, porque el UID es la prueba, y si se rechaza el mensaje debe decir la verdad (el UID es correcto) y dar un remedio real. Bloqueante 2 (argv.helper.ts, readFlagList, y push.script.ts readEnvironmentLinks): repetir --environment-link se ignora en silencio, aunque el --help de la CLI (packages/cli/cli.script.ts) y docs/CLI.md prometen "Repeat, or separate with commas" / "repeatable and comma-separated". La causa es que readFlagList se apoya en readFlag, que solo ve la primera aparicion (argv.indexOf). Con los cuatro entornos por defecto, la forma documentada de vincular varios esta rota: readFlagList(["--environment-link=Local=a","--environment-link=Dev=b"]) devuelve ["Local=a"]. El usuario anade la segunda bandera, se ignora, el push vuelve a fallar en el segundo entorno y el nextAction le pide repetir el mismo flag: bucle sin salida. La forma con comas si funciona. Arreglo minimo: readFlagList acumula todas las apariciones del flag (formas --flag=v y --flag v).

## acceptance

- Una coincidencia solo por nombre no autoriza una modificación aunque sea única. Las actualizaciones requieren una vinculación de proyecto, workspace y entorno con el UID remoto, validada dentro del workspace antes de escribir.
- Conservar creación y actualización de entornos gestionados, con una forma explícita de vincular los ya existentes. CLI, web y escritorio consumen la misma decisión del núcleo. El modo sin entornos continúa disponible.
- Simular en un mismo workspace dos backends con entorno Local y un entorno manual, incluyendo vínculos ausentes, UID rechazado, primera creación y actualización legítima. Las situaciones de identidad irresuelta deben abortar antes de escribir y la salida nunca expone las variables o credenciales remotas.
