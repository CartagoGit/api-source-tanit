---
id: x00140
title: "Verificar la identidad de los entornos Postman antes de actualizarlos"
kind: fix
status: ready
type: proposal
track: general
date: 2026-12-01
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
- **Files**: `packages/core/domain/postman-api.service.ts`, `packages/core/domain/push-artifacts.service.ts`, `packages/contracts/interfaces/core/domain.interface.ts`, `packages/contracts/interfaces/cli/push-outcome.interface.ts`, `packages/contracts/constants/core/application-api.constant.ts`, `packages/core/application-api/push.handler.ts`, `packages/cli/commands/push.script.ts`, `tests/core/postman-api.service.spec.ts`, `tests/cli/remaining-command-branches.spec.ts`
- **Gate**: e2e
- **Decisions**: El entorno se reconoce por el id que Tanit deriva para el, igual que las colecciones; un nombre no autoriza una escritura. Cuando el entorno ya existia con el mismo nombre y nada lo vincula a este proyecto, la subida se detiene antes de escribir y dice como vincularlo (`--environment-link=<nombre>=<uid>`), que se comprueba contra el workspace antes de usarlo. La vinculacion es la unica forma de escribir sobre un entorno ajeno, y la decision vive en el nucleo: el CLI, la web y el escritorio consumen la misma. La app no necesita cambio: ya muestra el motivo y la accion siguiente del fallo, y consume la misma decision del nucleo.
- acceptance:
  - "Una coincidencia solo por nombre no autoriza una modificación aunque sea única. Las actualizaciones requieren una vinculación de proyecto, workspace y entorno con el UID remoto, validada dentro del workspace antes de escribir."
  - "Conservar creación y actualización de entornos gestionados, con una forma explícita de vincular los ya existentes. CLI, web y escritorio consumen la misma decisión del núcleo. El modo sin entornos continúa disponible."
  - "Simular en un mismo workspace dos backends con entorno Local y un entorno manual, incluyendo vínculos ausentes, UID rechazado, primera creación y actualización legítima. Las situaciones de identidad irresuelta deben abortar antes de escribir y la salida nunca expone las variables o credenciales remotas."

## acceptance

- Una coincidencia solo por nombre no autoriza una modificación aunque sea única. Las actualizaciones requieren una vinculación de proyecto, workspace y entorno con el UID remoto, validada dentro del workspace antes de escribir.
- Conservar creación y actualización de entornos gestionados, con una forma explícita de vincular los ya existentes. CLI, web y escritorio consumen la misma decisión del núcleo. El modo sin entornos continúa disponible.
- Simular en un mismo workspace dos backends con entorno Local y un entorno manual, incluyendo vínculos ausentes, UID rechazado, primera creación y actualización legítima. Las situaciones de identidad irresuelta deben abortar antes de escribir y la salida nunca expone las variables o credenciales remotas.
