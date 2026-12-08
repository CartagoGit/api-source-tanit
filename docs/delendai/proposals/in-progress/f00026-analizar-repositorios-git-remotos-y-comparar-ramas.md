---
id: f00026
title: "Analizar repositorios Git remotos y comparar ramas"
kind: feat
status: in-progress
type: proposal
track: general
date: 2026-11-30
last-transition-id: bcd0341b-5ba9-4352-aeab-b6a7ff96fe7f
last-correlation-id: bcd0341b-5ba9-4352-aeab-b6a7ff96fe7f
last-transition-from: ready
last-transition-at: 2026-12-08T06:45:00.633Z
---

# f00026 — Analizar repositorios Git remotos y comparar ramas

## goal

Analizar un frontend o backend desde una URL Git y una rama, sin pedir al usuario una copia local. Mostrar únicamente el inventario de la rama seleccionada en el informe principal y un anexo plegado con diferencias frente a las ramas que el usuario elija.

## why

El descubrimiento y la comparación de contratos deben funcionar con proyectos alojados en GitHub, GitLab, Bitbucket o servidores Git propios, incluidos monorepos. Comparar observaciones fijadas a commits evita atribuir diferencias a una rama que se movió durante el análisis.

## non-goals

- Ejecutar hooks, código, instalación de dependencias o compilaciones del repositorio analizado.
- Rastrear todas las ramas automáticamente o asumir compatibilidad Git desde una web estática sin un servicio de análisis configurado.
- Introducir APIs específicas de proveedores ni activar llaveros gráficos automáticamente.

## slices

- global_gate: type

### S1 — Resolver ramas Git y preparar fuentes remotas
- **Status**: pending
- **Files**: `new:packages/core/sources/git-remote-source.ts`, `new:packages/core/sources/git-remote-source.test.ts`
- **Gate**: type
- acceptance:
  - "Resolver una URL Git HTTPS y un nombre literal de rama por refs/heads, usar la rama predeterminada que anuncia el remoto si no se indica otra, y registrar la rama efectiva y el SHA exacto analizado. Cubrir con pruebas un Git remoto de prueba sin depender de un proveedor público."
  - "Preparar el árbol en un directorio gestionado con límites de tiempo y tamaño, cancelación y limpieza. No ejecutar código, hooks, submódulos ni filtros del repositorio. Validar que la ruta opcional de monorepo queda dentro del árbol."
  - "Distinguir URL, rama, red, cancelación y acceso denegado. Admitir repositorios públicos mediante Git estándar y definir una interfaz explícita para credenciales autorizadas de privados sin guardar secretos en URLs, resultados o logs. Mantener el transporte extensible para remotos en los que Git solo se ofrece por SSH. Definir el control de destinos y del acceso a redes privadas para servicios web antes de habilitar URL de usuario en ellos."
- ledger: {"activeMs":395493,"agent":"minimax-m3","at":"2026-12-08T07:07:04.493Z","generation":1,"models":[{"model":"minimax-m3","role":"primary"}],"outcome":"accepted","phase":"implement","unit":"wip/minimax-m3/implement/f00026-S1-g1/git-remote-branches","wallMs":9943493}

### S2 — Usar fuentes remotas en el análisis canónico
- **Status**: pending
- **DependsOn**: [S1]
- **Files**: `new:packages/core/sources/project-source.service.ts`, `packages/core/discovery/client-usage.service.ts`, `new:packages/core/sources/project-source.service.test.ts`, `packages/core/application-api/client-usage.handler.ts`, `packages/cli/commands/client-usage.script.ts`, `integrations/delendai/src/lib/tools/client-usage.tool.ts`, `tests/e2e/client-usage.test.ts`
- **Gate**: type
- acceptance:
  - "Usar un descriptor común de fuente local o remota con URL, rama y subdirectorio opcional. Elegir cada frontend y backend de forma independiente para admitir monorepos, fuentes mixtas y varios proyectos por comparación, como un frontend conectado a varios backends."
  - "Reutilizar el escaneo estático existente y sus versiones de detectores. Exponer los mismos resultados y procedencia en CLI, Application API y MCP. Cachear por fuente, SHA, subdirectorio y configuración del análisis con límites explícitos."
  - "Verificar el comportamiento local existente y la equivalencia con un árbol remoto fijado al mismo commit. Confirmar que una rama que avanza no cambia la procedencia de un resultado previo."

### S3 — Calcular diferencias verificables entre ramas
- **Status**: pending
- **DependsOn**: [S2]
- **Files**: `new:packages/core/sources/remote-branch-diff.service.ts`, `packages/core/session/history-diff.helper.ts`, `new:packages/core/sources/remote-branch-diff.service.test.ts`
- **Gate**: type
- acceptance:
  - "Reutilizar las identidades portables de x00136 y emitir un único contrato de diferencias. Resolver la identidad relativa entre instantáneas aunque una rama añada un servicio cuyo alias histórico coincida con otro. Comparar bajo demanda la rama seleccionada con una o varias ramas explícitas de su remoto y conservar ambos SHA, etiquetas y ubicaciones de evidencia."
  - "Distinguir endpoints agregados, ausentes o modificados en método, ruta, parámetros, payload, respuestas y tipos cuando el escaneo aporte evidencia. Para frontend, mostrar adiciones o cambios en peticiones, transporte y contrato observado. Separar ausencia en un inventario de detección incompleta o sin resolver."
  - "Mantener la selección independiente por frontend y backend. Comprobar en fixtures ramas divergentes y cambios con el mismo endpoint, y mantener los resultados de la rama principal disponibles si falla una comparación secundaria."

### S4 — Seleccionar fuentes y consultar el anexo en web y escritorio
- **Status**: pending
- **DependsOn**: [S3]
- **Files**: `packages/app/src/app/features/client-usage/client-usage.component.ts`, `packages/app/src/app/features/client-usage/client-usage.component.html`, `packages/app/src/app/features/client-usage/client-links.component.ts`, `new:docs/remote-git-sources.md`
- **Gate**: type
- acceptance:
  - "Permitir pegar la URL, seleccionar o escribir la rama y escoger servicios o subdirectorios de frontend y backend. Mostrar la rama que se analizará antes de iniciar y el SHA exacto en el resultado. Mostrar el anexo cerrado inicialmente y solicitar diferencias al elegir las ramas de referencia."
  - "Representar estados de acceso, progreso, cancelación y errores con mensajes traducidos. En web sin Application API con capacidad Git, explicar qué conexión habilita el análisis remoto y conservar disponible el flujo local que corresponda a esa instalación."
  - "Cubrir de extremo a extremo la selección de un backend y un frontend, un monorepo, la comparación de ramas y la recuperación ante una rama inaccesible. Documentar alojamientos, límites y credenciales compatibles."

## acceptance

- Resolver una URL Git HTTPS y un nombre literal de rama por refs/heads, usar la rama predeterminada que anuncia el remoto si no se indica otra, y registrar la rama efectiva y el SHA exacto analizado. Cubrir con pruebas un Git remoto de prueba sin depender de un proveedor público.
- Preparar el árbol en un directorio gestionado con límites de tiempo y tamaño, cancelación y limpieza. No ejecutar código, hooks, submódulos ni filtros del repositorio. Validar que la ruta opcional de monorepo queda dentro del árbol.
- Distinguir URL, rama, red, cancelación y acceso denegado. Admitir repositorios públicos mediante Git estándar y definir una interfaz explícita para credenciales autorizadas de privados sin guardar secretos en URLs, resultados o logs. Mantener el transporte extensible para remotos en los que Git solo se ofrece por SSH. Definir el control de destinos y del acceso a redes privadas para servicios web antes de habilitar URL de usuario en ellos.
- Usar un descriptor común de fuente local o remota con URL, rama y subdirectorio opcional. Elegir cada frontend y backend de forma independiente para admitir monorepos, fuentes mixtas y varios proyectos por comparación, como un frontend conectado a varios backends.
- Reutilizar el escaneo estático existente y sus versiones de detectores. Exponer los mismos resultados y procedencia en CLI, Application API y MCP. Cachear por fuente, SHA, subdirectorio y configuración del análisis con límites explícitos.
- Verificar el comportamiento local existente y la equivalencia con un árbol remoto fijado al mismo commit. Confirmar que una rama que avanza no cambia la procedencia de un resultado previo.
- Reutilizar las identidades portables de x00136 y emitir un único contrato de diferencias. Resolver la identidad relativa entre instantáneas aunque una rama añada un servicio cuyo alias histórico coincida con otro. Comparar bajo demanda la rama seleccionada con una o varias ramas explícitas de su remoto y conservar ambos SHA, etiquetas y ubicaciones de evidencia.
- Distinguir endpoints agregados, ausentes o modificados en método, ruta, parámetros, payload, respuestas y tipos cuando el escaneo aporte evidencia. Para frontend, mostrar adiciones o cambios en peticiones, transporte y contrato observado. Separar ausencia en un inventario de detección incompleta o sin resolver.
- Mantener la selección independiente por frontend y backend. Comprobar en fixtures ramas divergentes y cambios con el mismo endpoint, y mantener los resultados de la rama principal disponibles si falla una comparación secundaria.
- Permitir pegar la URL, seleccionar o escribir la rama y escoger servicios o subdirectorios de frontend y backend. Mostrar la rama que se analizará antes de iniciar y el SHA exacto en el resultado. Mostrar el anexo cerrado inicialmente y solicitar diferencias al elegir las ramas de referencia.
- Representar estados de acceso, progreso, cancelación y errores con mensajes traducidos. En web sin Application API con capacidad Git, explicar qué conexión habilita el análisis remoto y conservar disponible el flujo local que corresponda a esa instalación.
- Cubrir de extremo a extremo la selección de un backend y un frontend, un monorepo, la comparación de ramas y la recuperación ante una rama inaccesible. Documentar alojamientos, límites y credenciales compatibles.
