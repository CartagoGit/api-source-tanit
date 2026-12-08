---
id: r-b302ec23
title: "SCSS con BEM anidado: el bloque una vez, los elementos y modificadores colgando"
kind: refactor
status: in-progress
type: proposal
track: general
date: 2026-12-08
delendai-version: 0.4.7
createdAt: 2026-12-08T01:59:15.136Z
last-transition-id: c9b0ad4e-28f3-4406-9c9c-9e269085e357
last-correlation-id: c9b0ad4e-28f3-4406-9c9c-9e269085e357
last-transition-from: ready
last-transition-at: 2026-12-08T06:43:06.837Z
---

# r-b302ec23 — SCSS con BEM anidado: el bloque una vez, los elementos y modificadores colgando

## goal

Que las hojas de estilo de la aplicacion usen BEM anidado: el nombre del bloque aparece una sola vez y de el cuelgan los elementos con `&__` y los modificadores con `&--`.

## why

Auditoria del 2026-12-08: de las 38 hojas de estilo de componente, **ninguna** usa el BEM anidado con `&__` y `&--`. La forma que se usa en todas partes es un prefijo plano con guion (`client-usage-root`, `endpoint-row`, `contract-field`), que no es BEM. Ademas hay cuatro selectores que repiten el nombre del bloque de forma literal (`.tanit-button--primary` en `primitives.scss`, `.technology-logo--dark` en la ficha de tecnologia y `.technology-details--call` en su hoja compartida), y muchas hojas dan estilo a etiquetas crudas (`header`, `p`, `strong`) en vez de a clases de bloque. Con encapsulacion de Angular eso no rompe nada, pero tampoco es BEM: el bloque no existe como bloque.

## non-goals

- No cambiar el aspecto de la interfaz: la migracion es de nombres, no de reglas.
- No tocar los tokens de color ni de espacio: los valores no cambian.
- No reescribir las plantillas: solo se renombran las clases que aparecen en ellas.

## slices

- global_gate: none

### S1 — S1
- **Status**: pending
- **Files**: `packages/app/src/styles/tokens.scss`, `packages/app/src/styles/typography.scss`, `packages/app/src/styles/motion.scss`, `packages/app/src/styles/primitives.scss`, `packages/app/src/styles/workflow.scss`, `packages/app/src/app/shared/badge/badge.component.scss`, `packages/app/src/app/shared/technology-inventory/technology-details.scss`, `packages/app/src/app/shared/technology-inventory/technology-inventory.component.scss`, `packages/app/src/app/shared/virtual-scroll/virtual-scroller.component.scss`, `packages/app/src/app/shell/app-shell.component.scss`, `packages/app/src/app/shell/app-shell.component.html`, `packages/app/src/app/shell/command-palette.component.scss`, `packages/app/src/app/shell/command-palette.component.html`, `packages/app/src/app/shell/sidebar.component.scss`, `packages/app/src/app/shell/sidebar.component.html`
- **Gate**: lint
- **Decisions**: Hoy el repo usa un prefijo plano con guion (`client-usage-root`), que no es BEM: la forma pedida es `.bloque { &__elemento { … } &--modificador { … } }`. La migracion renombra las clases en las hojas y en las plantillas que las usan, y sustituye los selectores de etiqueta cruda (`header`, `p`, `strong`) por clases de bloque. Los tokens de color y de espacio no cambian: cambia el nombre, no el valor. Los componentes `tanit-button` y `tanit-empty-state` quedan fuera porque se borran en otra slice.
- acceptance:
  - "tests/app/component-styles.spec.ts: el nombre de bloque aparece una sola vez en la hoja y los elementos y modificadores cuelgan de el."
  - "tests/app/component-styles.spec.ts: ninguna hoja de estilo repite el nombre del bloque de forma literal."
- ledger: {"activeMs":0,"agent":"minimax-m3","at":"2026-12-08T17:15:05.693Z","generation":1,"models":[{"model":"minimax-m3","role":"primary"}],"outcome":"accepted","phase":"implement","unit":"wip/minimax-m3/implement/r-b302ec23-S1-g1/scss-con-bem-anidado-el-bloque-una-vez-los","wallMs":27802693}

### S2 — S2
- **Status**: pending
- **Files**: `packages/app/src/app/features/check/check.component.html`, `packages/app/src/app/features/client-usage/client-contract-evidence.component.html`, `packages/app/src/app/features/client-usage/client-links.component.html`, `packages/app/src/app/features/client-usage/client-usage.component.html`, `packages/app/src/app/features/client-usage/client-contract-evidence.component.scss`, `packages/app/src/app/features/client-usage/client-links.component.scss`, `packages/app/src/app/features/client-usage/client-usage.component.scss`, `packages/app/src/app/features/diagnostics/diagnostics.component.html`, `packages/app/src/app/features/diagnostics/diagnostics.component.scss`, `packages/app/src/app/features/endpoints/endpoint-detail.component.html`, `packages/app/src/app/features/endpoints/endpoint-detail.component.scss`, `packages/app/src/app/features/endpoints/endpoints-list.component.html`, `packages/app/src/app/features/endpoints/endpoints-list.component.scss`, `packages/app/src/app/features/endpoints/filters.component.html`, `packages/app/src/app/features/endpoints/filters.component.scss`, `packages/app/src/app/features/endpoints/schema-viewer.component.html`, `packages/app/src/app/features/endpoints/schema-viewer.component.scss`, `packages/app/src/app/features/exports/export-center.component.html`, `packages/app/src/app/features/exports/export-center.component.scss`, `packages/app/src/app/features/exports/export-preview.component.html`, `packages/app/src/app/features/exports/export-preview.component.scss`, `packages/app/src/app/features/exports/export-summary.component.html`, `packages/app/src/app/features/exports/export-summary.component.scss`, `packages/app/src/app/features/exports/format-capabilities.component.html`, `packages/app/src/app/features/exports/format-capabilities.component.scss`, `packages/app/src/app/features/help/help.component.html`, `packages/app/src/app/features/help/help.component.scss`, `packages/app/src/app/features/history/history-diff.component.html`, `packages/app/src/app/features/history/history-diff.component.scss`, `packages/app/src/app/features/history/history-list.component.html`, `packages/app/src/app/features/history/history-list.component.scss`, `packages/app/src/app/features/home/folder-picker.component.html`, `packages/app/src/app/features/home/folder-picker.component.scss`, `packages/app/src/app/features/home/home.component.html`, `packages/app/src/app/features/home/home.component.scss`, `packages/app/src/app/features/home/recent-projects.component.html`, `packages/app/src/app/features/home/recent-projects.component.scss`, `packages/app/src/app/features/live/live-toggle.component.html`, `packages/app/src/app/features/push/push-to-postman.component.html`, `packages/app/src/app/features/services/service-detail.component.html`, `packages/app/src/app/features/services/service-detail.component.scss`, `packages/app/src/app/features/services/services-list.component.html`, `packages/app/src/app/features/services/services-list.component.scss`, `packages/app/src/app/features/settings/settings.component.html`, `packages/app/src/app/features/settings/settings.component.scss`, `packages/app/src/app/features/stats/stats.component.html`, `packages/app/src/app/features/stats/stats.component.scss`, `packages/app/src/app/features/sync/sync.component.html`, `packages/app/src/app/features/validate/validate.component.html`
- **Gate**: lint
- **Decisions**: Mismo criterio que en la capa global: el bloque aparece una vez y de el cuelgan `&__elemento` y `&--modificador`. Las plantillas se renombran a la vez que las hojas, porque las dos caras del nombre tienen que moverse juntas o la vista se queda sin estilos.
- acceptance:
  - "tests/app/component-styles.spec.ts: el nombre de bloque aparece una sola vez en la hoja y los elementos y modificadores cuelgan de el."
  - "tests/app/component-styles.spec.ts: ninguna hoja de estilo repite el nombre del bloque de forma literal."
- ledger: {"activeMs":537034,"agent":"minimax-m3","at":"2026-12-08T07:24:41.034Z","generation":1,"models":[{"model":"minimax-m3","role":"primary"}],"outcome":"accepted","phase":"implement","unit":"wip/minimax-m3/implement/r-b302ec23-S2-g1/bem-features","wallMs":13359034}

### S3 — S3
- **Status**: pending
- **Files**: `new:scripts/gates/lint-nested-bem.script.ts`, `new:tests/app/component-styles.spec.ts`, `packages/app/src/app/shared/github-mark.component.scss`
- **Gate**: lint
- **Decisions**: El gate llega en la ultima slice, cuando ya no queda ninguna hoja por migrar: un gate que falla mientras se migra deja a develop en rojo por una causa que se esta resolviendo. El gate comprueba las dos cosas: que el nombre del bloque aparezca una sola vez por hoja y que no haya un selector con el nombre del bloque repetido de forma literal.
- acceptance:
  - "tests/app/component-styles.spec.ts: ninguna hoja de estilo de componente repite el nombre de su bloque de forma literal."
  - "tests/app/component-styles.spec.ts: el gate de BEM anidado falla ante una hoja con un nombre de bloque repetido y sale 0 con las hojas del repo."

## acceptance

- tests/app/component-styles.spec.ts: el nombre de bloque aparece una sola vez en la hoja y los elementos y modificadores cuelgan de el.
- tests/app/component-styles.spec.ts: ninguna hoja de estilo repite el nombre del bloque de forma literal.
- tests/app/component-styles.spec.ts: el nombre de bloque aparece una sola vez en la hoja y los elementos y modificadores cuelgan de el.
- tests/app/component-styles.spec.ts: ninguna hoja de estilo repite el nombre del bloque de forma literal.
- tests/app/component-styles.spec.ts: ninguna hoja de estilo de componente repite el nombre de su bloque de forma literal.
- tests/app/component-styles.spec.ts: el gate de BEM anidado falla ante una hoja con un nombre de bloque repetido y sale 0 con las hojas del repo.

## Ledger

Contributions to the proposal as a whole, one record per line.
- ledger: {"activeMs":55128,"agent":"minimax-m3","at":"2026-12-08T01:59:19.872Z","generation":1,"models":[{"model":"minimax-m3","role":"primary"}],"outcome":"accepted","phase":"create","unit":"wip/minimax-m3/create/r-b302ec23-all-g1/nested-bem","wallMs":55128}
