---
id: x00134
title: "Mantener el lint de refs en solo lectura con DelendAI estable"
kind: fix
status: review
type: proposal
track: general
date: 2026-11-30
last-transition-id: d28a5af4-9e64-4309-b490-10d31b95dd45
last-correlation-id: d28a5af4-9e64-4309-b490-10d31b95dd45
last-transition-from: in-progress
last-transition-at: 2026-11-30T07:46:47.955Z
shipped-in:
  - "4536871fbb11132015756b3ec8e1e25afd229867"
---

# x00134 — Mantener el lint de refs en solo lectura con DelendAI estable

## goal

El gate de refs consulta los mismos cuatro veredictos del doctor de DelendAI apuntando al repositorio, y deja el checkout intacto tanto con el CLI global instalado como en la CI de Tanit.

## why

DelendAI 0.4.2 ejecuta migraciones de host si work doctor arranca con Tanit como directorio del proceso. El lint local que lo invoca así reescribe MCP, grants y agentes y luego falla en lint:clean-tree. Se comprobó en 0.4.2 y 0.3.0 que un directorio temporal sin adopción y el argumento global --workspace apuntando a Tanit producen 19 veredictos reales con el checkout intacto. El arranque MCP como tal se sigue en x00133.

## non-goals

- Mantener la política, los veredictos, los remedios y la alternativa Git actuales.
- Resolver en su propuesta el cambio de nombre que DelendAI realiza al arrancar MCP.

## slices

- global_gate: lint

### S1 — Consultar el doctor desde un directorio de arranque aislado
- **Status**: done
- **Files**: `scripts/gates/lint-work-refs.script.ts`, `tests/scripts-gates/lint-work-refs.spec.ts`
- **Gate**: lint
- acceptance:
  - "El proceso ejecuta el CLI global DelendAI con --workspace apuntando al checkout analizado y arranca en un directorio temporal limpio que se elimina incluso si la herramienta no responde."
  - "El gate conserva los veredictos de un doctor con salida 4 y usa la comprobación Git habitual si el CLI está ausente o la salida no es utilizable."
  - "Verificar con el CLI estable instalado que lint:work-refs y lint:clean-tree consecutivos terminan correctamente y el estado Git se mantiene idéntico. Verificar los casos de cobertura del gate y el CI requerido."
- shipped-in: `cc2170410139`
- review-state: done
- review-implementer: openai-gpt-6.2-sol
- review-reviewer: openai-gpt-5.6-luna
- review-log: approved by openai-gpt-5.6-luna — verified at 4536871fbb11, validate exit 0 and tests 19/19 claimed, no recorded run cited; acceptance 3/3: (1) source cc217041; focused 19/19; proof proved=true (2) source/test audit; native doctor receipt passes (3) native doctor receipt; focused 19/19; CI 46376409607 success — Independent S1 review at exact merged PR #294 tip 4536871fbb11132015756b3ec8e1e25afd229867; implementation source cc217041013966c4c4270ca2ad545f979299066f and submitted head 83294e71f6bdca597faf74102990c7a57272a7b2. No material issue found.

## acceptance

- El proceso ejecuta el CLI global DelendAI con --workspace apuntando al checkout analizado y arranca en un directorio temporal limpio que se elimina incluso si la herramienta no responde.
- El gate conserva los veredictos de un doctor con salida 4 y usa la comprobación Git habitual si el CLI está ausente o la salida no es utilizable.
- Verificar con el CLI estable instalado que lint:work-refs y lint:clean-tree consecutivos terminan correctamente y el estado Git se mantiene idéntico. Verificar los casos de cobertura del gate y el CI requerido.
