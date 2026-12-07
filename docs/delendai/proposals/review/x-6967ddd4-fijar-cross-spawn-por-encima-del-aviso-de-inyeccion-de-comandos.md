---
id: x-6967ddd4
title: "Fijar cross-spawn por encima del aviso de inyeccion de comandos"
kind: fix
status: review
type: proposal
track: general
date: 2026-12-05
delendai-version: 0.4.4
createdAt: 2026-12-05T01:46:18.200Z
last-transition-id: 7cd529f2-a221-4290-983b-0ec43c12ba25
last-correlation-id: 7cd529f2-a221-4290-983b-0ec43c12ba25
shipped-in:
  - "5702a2cb"
last-transition-from: in-progress
last-transition-at: 2026-12-05T03:08:19.706Z
---

# x-6967ddd4 — Fijar cross-spawn por encima del aviso de inyeccion de comandos

## goal

Que la puerta `security:audit` vuelva a estar en verde: hoy falla en `cross-spawn@7.1.0` (GHSA-w3gc-668g-rf8f, inyeccion de comandos en Windows), y como la prueba de una unidad la ejecuta, ninguna publicacion puede aterrizar mientras siga en rojo.

## why

El aviso GHSA-w3gc-668g-rf8f afecta a `cross-spawn` 7.0.0-7.1.1 y llega a Tanit por `@tanit/app` > `@angular/cli` > `@modelcontextprotocol/sdk`. El repositorio ya resuelve cada aviso asi: hay veinticuatro pines en `overrides` de `package.json`. Fijar `cross-spawn` en la linea 7.x corregida sigue ese patron y no toca el codigo del producto.

## non-goals

- No actualizar `@modelcontextprotocol/sdk` ni `@angular/cli`: el aviso se cierra con el pin.
- No tocar el codigo del producto.
- No relajar la puerta: no se baja el nivel de la auditoria ni se anade una lista de excepciones.

## slices

- global_gate: none

### S1 — S1
- **Status**: done
- **Files**: `package.json`, `bun.lock`
- **Gate**: lint
- **Decisions**: El aviso llega por una dependencia transitiva (`@modelcontextprotocol/sdk` > `@angular/cli` > `cross-spawn`), asi que la unica palanca es el pin. El repositorio ya resuelve cada aviso asi: hay veinticuatro pines en `overrides` de `package.json`, y este se suma a ellos. Se fija la linea 7.x corregida (7.1.2) y no la 8: un cambio de mayor dentro de una dependencia transitiva no lo pide este arreglo.
- acceptance:
  - ""`bun run security:audit` sale 0: no encuentra ninguna vulnerabilidad alta.""
  - ""`bun audit --audit-level=high` sale 0.""
  - ""`bun install --frozen-lockfile` sale 0: el lockfile y el manifiesto concuerdan.""
- ledger: {"activeMs":95531,"agent":"minimax-m3","at":"2026-12-05T21:40:52.531Z","generation":1,"models":[{"model":"minimax-m3.1-flash","role":"primary"}],"outcome":"accepted","phase":"review","unit":"wip/minimax-m3/review/x-6967ddd4-S1-g1/review-x-6967ddd4-S1","wallMs":15899531}

## acceptance

- "`bun run security:audit` sale 0: no encuentra ninguna vulnerabilidad alta."
- "`bun audit --audit-level=high` sale 0."
- "`bun install --frozen-lockfile` sale 0: el lockfile y el manifiesto concuerdan."
