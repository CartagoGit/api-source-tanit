---
id: r-88e88ddf
title: "La limpieza que pidio el ciclo: codigo muerto, dependencias, duplicados y bugs"
kind: refactor
status: in-progress
type: proposal
track: general
date: 2026-12-08
delendai-version: 0.4.7
createdAt: 2026-12-08T01:54:19.377Z
last-transition-id: d7285d8a-ba91-4708-bf56-95310f7048de
last-correlation-id: d7285d8a-ba91-4708-bf56-95310f7048de
last-transition-from: ready
last-transition-at: 2026-12-08T08:55:29.288Z
---

# r-88e88ddf — La limpieza que pidio el ciclo: codigo muerto, dependencias, duplicados y bugs

## goal

Que el repo no tenga codigo muerto, dependencias que nadie usa, codigo vendorizado por duplicado, ni una sola verdad repetida en cuatro sitios; y que los bugs medidos queden corregidos con su comprobacion.

## why

Auditoria del 2026-12-08 sobre el repo recien released. Lo que salio, medido: dos componentes Angular enteros estan **huerfanos** (`tanit-button` y `tanit-empty-state` no los usa ninguna plantilla, y el gate no los ve porque un componente huerfano reclama sus propios ficheros); la lista de secciones de la navegacion esta escrita en **cuatro** sitios (sidebar, app-shell, la plantilla y el mapa de comandos); `@angular/platform-browser-dynamic` y `@oxc-project/runtime` no los usa **nadie**, y `@angular/cdk` esta en las dependencias de la raiz cuando solo lo usa la app, de modo que cada consumidor de npm lo instala sin necesitarlo; tres lectores de `pnpm-workspace.yaml`, dos parsers de YAML, dos motores de glob y dos normalizadores de rutas estan **vendorizados por duplicado**; el SBOM no declara tres raices de runtime que el binario si importa; y el lockfile de la integracion **nunca se audita**.

## non-goals

- No cambiar el comportamiento del producto: la app hace lo mismo despues de la limpieza.
- No tocar la migracion de estilos a BEM ni la traduccion de la documentacion: van en sus propias propuestas porque tocan los mismos ficheros.
- No tocar la politica de integracion, ni la de release, ni la de firma.

## slices

- global_gate: none

### S1 — S1
- **Status**: pending
- **Files**: `removed:packages/app/src/app/shared/button/button.component.ts`, `removed:packages/app/src/app/shared/button/button.component.html`, `removed:packages/app/src/app/shared/button/button.component.scss`, `removed:packages/app/src/app/shared/empty-state/empty-state.component.ts`, `removed:packages/app/src/app/shared/empty-state/empty-state.component.html`, `removed:packages/app/src/app/shared/empty-state/empty-state.component.scss`, `new:scripts/gates/lint-dead-components.script.ts`, `new:tests/scripts-gates/lint-dead-components.spec.ts`
- **Gate**: lint
- **Decisions**: Se borran los componentes `tanit-button` y `tanit-empty-state`: ninguna plantilla los usa y el gate actual no los ve porque un componente huerfano reclama sus propios ficheros. Se anade un gate que si los ve, para que no vuelvan.
- acceptance:
  - "tests/scripts-gates/lint-dead-components.spec.ts: el gate de componentes muertos lista los componentes que ninguna plantilla usa y falla si queda alguno."
  - "tests/scripts-gates/lint-dead-components.spec.ts: un componente que una plantilla usa no aparece en la lista, aunque se llame igual que otro huerfano."
- ledger: {"activeMs":637000,"agent":"minimax-m3","at":"2026-12-08T13:24:43.471Z","generation":1,"models":[{"model":"minimax-m3.1-flash","role":"primary"}],"outcome":"accepted","phase":"implement","unit":"wip/minimax-m3/implement/r-88e88ddf-S1-g1/la-limpieza-que-pidio-el-ciclo-codigo-muerto","wallMs":23351471}

### S2 — S2
- **Status**: pending
- **Files**: `package.json`, `packages/app/package.json`, `bun.lock`, `new:scripts/gates/lint-dependency-hygiene.script.ts`, `new:tests/scripts-gates/lint-dependency-hygiene.spec.ts`
- **Gate**: lint
- **Decisions**: Se quitan `@angular/platform-browser-dynamic` y `@oxc-project/runtime` (cero importaciones), y `@angular/cdk` pasa a `packages/app`, que es el sitio que lo usa: hoy lo instala cada consumidor de npm sin usar nada. Las declaraciones duplicadas entre la raiz y `packages/app` se dejan en `packages/app` cuando la raiz no las necesita, y los rangos de Angular se alinean en la familia 20.3 para que no queden dos copias del arbol.
- acceptance:
  - "tests/scripts-gates/lint-dependency-hygiene.spec.ts: el gate de higiene de dependencias falla si un paquete declarado no tiene ninguna importacion en el arbol."
  - "tests/scripts-gates/lint-dependency-hygiene.spec.ts: el gate falla si un paquete aparece declarado en dos manifiestos con rangos distintos."
- ledger: {"activeMs":323000,"agent":"minimax-m3","at":"2026-12-08T16:44:42.964Z","generation":1,"models":[{"model":"minimax-m3","role":"primary"}],"outcome":"accepted","phase":"implement","unit":"wip/minimax-m3/implement/r-88e88ddf-S2-g1/la-limpieza-que-pidio-el-ciclo-codigo-muerto","wallMs":34206964}

### S3 — S3
- **Status**: pending
- **Files**: `new:packages/app/src/app/shell/navigation-sections.constant.ts`, `packages/app/src/app/shell/sidebar.component.ts`, `packages/app/src/app/shell/app-shell.component.ts`, `packages/app/src/app/shell/app-shell.component.html`, `packages/app/src/app/core/host/secure-storage.service.ts`, `packages/app/src/app/features/settings/settings.component.ts`, `packages/app/src/app/features/push/push-to-postman.component.ts`, `new:packages/app/src/styles/_breakpoints.scss`
- **Gate**: lint
- **Decisions**: La lista de secciones vive en un solo modulo (id, etiqueta, grupo, componente) y de ahi la leen la barra lateral, la concha y la plantilla. La clave del almacen seguro de Postman pasa a una constante exportada. Los breakpoints pasan a variables SCSS.
- acceptance:
  - "tests/app/navigation.spec.ts: la lista de secciones se lee de un solo sitio y la plantilla no repite ningun identificador de seccion."
  - "tests/core/secure-storage.spec.ts: la clave del almacen seguro de Postman es la misma constante en los dos lados que la usan."

### S4 — S4
- **Status**: pending
- **Files**: `new:packages/core/helpers/pnpm-workspace.helper.ts`, `packages/core/helpers/yaml.helper.ts`, `new:packages/core/helpers/workspace-glob.helper.ts`, `new:packages/core/helpers/platform-paths.helper.ts`, `packages/core/index/workspace-resolver.service.ts`, `packages/core/module-resolution/workspace-resolver.service.ts`, `packages/core/discovery/monorepo-detector.helper.ts`, `packages/core/index/manifest-reader.service.ts`
- **Gate**: lint
- **Decisions**: El codigo vendorizado se unifica en helpers de `packages/core/helpers/`: un lector de `pnpm-workspace.yaml`, un parser de YAML, un motor de glob y un normalizador de rutas. El emitter de YAML se queda aparte, porque escribe y no lee.
- acceptance:
  - "tests/core/workspace-glob.spec.ts: los motores de glob resuelven el mismo patron con la misma respuesta, y el test falla si divergen."
  - "tests/core/host-config.spec.ts: el lector de espacios de trabajo de pnpm y el de manifest devuelven la misma lista de paquetes para el mismo fichero."

### S5 — S5
- **Status**: pending
- **Files**: `packages/app/src/app/shared/github-mark.component.scss`, `packages/contracts/constants/release/sbom.constant.ts`, `.github/workflows/integration-delendai.yml`, `new:tests/scripts-gates/sbom-runtime-roots.spec.ts`
- **Gate**: lint
- **Decisions**: Se arreglan tres bugs medidos: una declaracion `fill` muerta en el icono de GitHub, el SBOM que no declara tres raices de runtime que el binario si importa (los tres compiladores de frontend), y el lockfile de la integracion que nunca se audita.
- acceptance:
  - "tests/scripts-gates/sbom-runtime-roots.spec.ts: el SBOM declara como raiz de runtime cada paquete que el binario importa de verdad, y el test falla si falta uno."
  - "tests/scripts-gates/sbom-runtime-roots.spec.ts: la auditoria de dependencias cubre tambien el lockfile de la integracion, y el gate falla si no."
- ledger: {"activeMs":0,"agent":"minimax-m3","at":"2026-12-08T14:54:58.876Z","generation":1,"models":[{"model":"minimax-m3","role":"primary"}],"outcome":"accepted","phase":"implement","unit":"wip/minimax-m3/implement/r-88e88ddf-S5-g1/la-limpieza-que-pidio-el-ciclo-codigo-muerto","wallMs":5004876}

## acceptance

- tests/scripts-gates/lint-dead-components.spec.ts: el gate de componentes muertos lista los componentes que ninguna plantilla usa y falla si queda alguno.
- tests/scripts-gates/lint-dead-components.spec.ts: un componente que una plantilla usa no aparece en la lista, aunque se llame igual que otro huerfano.
- tests/scripts-gates/lint-dependency-hygiene.spec.ts: el gate de higiene de dependencias falla si un paquete declarado no tiene ninguna importacion en el arbol.
- tests/scripts-gates/lint-dependency-hygiene.spec.ts: el gate falla si un paquete aparece declarado en dos manifiestos con rangos distintos.
- tests/app/navigation.spec.ts: la lista de secciones se lee de un solo sitio y la plantilla no repite ningun identificador de seccion.
- tests/core/secure-storage.spec.ts: la clave del almacen seguro de Postman es la misma constante en los dos lados que la usan.
- tests/core/workspace-glob.spec.ts: los motores de glob resuelven el mismo patron con la misma respuesta, y el test falla si divergen.
- tests/core/host-config.spec.ts: el lector de espacios de trabajo de pnpm y el de manifest devuelven la misma lista de paquetes para el mismo fichero.
- tests/scripts-gates/sbom-runtime-roots.spec.ts: el SBOM declara como raiz de runtime cada paquete que el binario importa de verdad, y el test falla si falta uno.
- tests/scripts-gates/sbom-runtime-roots.spec.ts: la auditoria de dependencias cubre tambien el lockfile de la integracion, y el gate falla si no.

## Ledger

Contributions to the proposal as a whole, one record per line.
- ledger: {"activeMs":24000,"agent":"minimax-m3","at":"2026-12-08T01:54:24.547Z","generation":1,"models":[{"model":"minimax-m3","role":"primary"}],"outcome":"accepted","phase":"create","unit":"wip/minimax-m3/create/r-88e88ddf-all-g1/standards-cleanup","wallMs":24000}
