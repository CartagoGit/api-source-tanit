---
id: a00022
title: "Verificar los requisitos de la siguiente minor de Tanit"
kind: audit
status: review
type: proposal
track: general
date: 2026-11-30
last-transition-id: 1b329766-56b3-407c-b353-5e42e940cf7f
last-correlation-id: 1b329766-56b3-407c-b353-5e42e940cf7f
last-transition-from: in-progress
last-transition-at: 2026-12-06T17:53:17.917Z
shipped-in:
  - "b4223eb1795e0667f0a9995e31ca69a9d72d4042"
  - "d0541cf23f2bdeb8c85e0e2ae2a7c3043c7c1deb"
  - "74c0cb57bbe67993b87dbd571c4edb1a7a2e7868"
  - "041a7a39c8b4ce5d148eeebfc6d186cc8bdb230e"
---

# a00022 — Verificar los requisitos de la siguiente minor de Tanit

## goal

Cerrar los fallos de transporte y exportación identificados en la auditoría y validar un candidato de la siguiente minor con pruebas reproducibles. Abrir la promoción a main cuando el mismo candidato pase los criterios de aceptación.

## why

La auditoría y la lectura de develop identificaron corrupción de assets binarios, confinamiento incompleto de lecturas, selección remota de destinos ambigua, esperas sin límite y casos de pérdida de contrato. Son fallos del flujo anunciado que conviene resolver antes de ampliar superficie.

## non-goals

- Requerir Git remoto f00026, implementar todos los frameworks de a00021 o esperar a su comparación avanzada antes de promocionar el flujo ya verificable.
- Requerir la cobertura exhaustiva de OpenAPI 3.1, la calibración de los 25 detectores, un rediseño completo de Angular ni la refactorización de módulos grandes en esta minor.
- Requerir escritorio Linux mientras s00001 siga abierto o anunciar plataformas cuya instalación no se haya comprobado. Mantener el enriquecimiento remoto opcional f00021 fuera del alcance de la versión.
- Dejar para después las mejoras de cobertura por superficie, alcance Angular de CI que amplía v00004, impacto de contrato en CI, comparaciones guardadas y el redimensionado x00139 salvo regresión en un recorrido esencial.

## slices

- global_gate: e2e

### S1 — Entregar assets intactos y conservar el confinamiento del bridge
- **Status**: done
- **Files**: `packages/cli/commands/ui.script.ts`, `packages/contracts/interfaces/core/bridge.interface.ts`, `packages/contracts/interfaces/core/static-asset.interface.ts`, `packages/contracts/interfaces/runtime.d.ts`, `packages/core/transport/static-asset.server.ts`, `packages/core/transport/http-bridge.server.ts`, `tests/transport/http-bridge.spec.ts`, `tests/cli/ui-static-assets.spec.ts`, `tests/cli/compiled-binary.test.ts`, `docs/API.md`
- **Gate**: e2e
- acceptance:
  - "Los recursos estáticos se sirven byte a byte con MIME correcto. Solo la página HTML recibe el token y su CSP existente. Las recargas de rutas Angular y la separación de errores y recursos ausentes se conservan. El ejecutable autocontenido resuelve su navegador desde el manifiesto embebido y conserva el confinamiento real para carpetas externas."
  - "Usar el confinamiento de rutas común y comprobar el destino real antes de leer. Validar que un destino no permitido se rechaza, sin leer datos externos, con fixtures controlados e inmovilizados. Un archivo legítimo bajo raíz y la página raíz siguen sirviéndose."
  - "Mapear los parámetros RPC inválidos a HTTP 400 y el método inexistente a 404, conservando el cuerpo JSON-RPC. Ejecutar las pruebas reales del servidor y no sustituir la validación del token y origen."
- review-state: done
- review-implementer: openai-gpt-6.2-sol
- review-reviewer: openai-gpt-5.6-luna
- review-log: approved by openai-gpt-5.6-luna — verified at b4223eb1795e, validate exit 0 and tests 24/24 claimed, no recorded run cited; acceptance 3/3: (1) /tmp/tanit31-static-proof-final.json, /tmp/tanit31-static-win.json, and /tmp/tanit31-static-embedded-win.json (2) /tmp/tanit31-static-win.json and /tmp/tanit31-static-embedded-win.json (3) 24 tests: 7 CLI and 17 HTTP; CI run /tmp/tanit31-static-land.run (46570707060) — Independent exact-head approval for b4223eb1795e0667f0a9995e31ca69a9d72d4042 integrated in ba0be23b5f39b0b1e1895e4335046bc4a5f3032b; 7 CLI and 17 HTTP tests, embedded bundle Windows proof, bytes/MIME, confinement, SPA reload, token/CSP, RPC 400/404 and origin/token checks verified; CI 46570707060.
- shipped-in: `ba0be23b5f39`

### S2 — Aislar la escritura de entornos y colecciones Postman por workspace
- **Status**: done
- **DependsOn**: [S1]
- **Files**: `packages/core/domain/postman-api.service.ts`, `tests/core/postman-api.service.spec.ts`, `tests/cli/remaining-command-branches.spec.ts`, `packages/contracts/interfaces/core/domain.interface.ts`
- **Gate**: type
- acceptance:
  - "Buscar entornos y colecciones del workspace solicitado según el parámetro oficial y actualizar por UID únicamente si la coincidencia por nombre o ID, respectivamente, es inequívoca. Con coincidencia duplicada o destino no verificable, mostrar error y evitar un PUT. La actualización requiere seleccionar workspace; una creación inequívoca puede usar el predeterminado."
  - "Pruebas deterministas con dos workspaces, nombres de entorno e IDs de colección repetidos, creación en el workspace correcto, coincidencia inequívoca y ambigüedad incluso entre páginas de colecciones. No depender de credenciales de una cuenta real."
- review-state: done
- review-implementer: openai-gpt-6.2-sol
- review-reviewer: openai-gpt-5.6-luna
- review-log: approved by openai-gpt-5.6-luna — verified at d0541cf23f2b, validate exit 0 and tests 29/29 claimed, no recorded run cited; acceptance 2/2: (1) /tmp/tanit31-postman-focused-final.log (29 servicio/CLI simulados), /tmp/tanit31-postman-proof-final.json; workspace filtering, no-verified-PUT guards, paginat… (2) /tmp/tanit31-postman-focused-final.log and /tmp/tanit31-postman-proof-final.json; all cases use deterministic simulated fetches without real credentials. — Independent exact-head approval for d0541cf23f2bdeb8c85e0e2ae2a7c3043c7c1deb integrated in bdba65ab78825d32f55808da1ee2b60bc2f6d9f6; CI 46573425890 green; 29 deterministic service/CLI tests, exact proof, workspace filtering, no unverified PUT, pagination and two-workspace ambiguity verified; no material issue.
- shipped-in: `bdba65ab7882`

### S3 — Recuperar la aplicación de operaciones HTTP detenidas
- **Status**: done
- **DependsOn**: [S2]
- **Files**: `packages/app/src/app/core/api/host-bridge.client.ts`, `tests/app/host-bridge.spec.ts`, `packages/app/src/app/core/i18n/locales/en.json`, `packages/app/src/app/core/i18n/locales/es.json`, `packages/app/src/app/core/i18n/locales/fr.json`
- **Gate**: e2e
- acceptance:
  - "Fijar un plazo finito diferenciado para operaciones interactivas y escaneo largo, incluyendo la obtención de token y el consumo de respuesta. Usar 5 segundos para el arranque y el selector de carpetas, 30 para operaciones interactivas y 120 para operaciones de análisis o escritura larga. Reutilizar la gestión de errores y conservar el flujo recuperable y traducido."
  - "Probar desconexión, respuesta detenida, recuperación, ejecución normal de escaneo y el canal Live con su política de streaming conservada."
- review-state: done
- review-implementer: openai-gpt-6.2-sol
- review-reviewer: openai-gpt-5.6-luna
- review-log: approved by openai-gpt-5.6-luna — verified at 74c0cb57bbe6, validate exit 0 and tests 26/26 claimed, no recorded run cited; acceptance 2/2: (1) Exact implementation c42f257f; DelendAI proof approved; 26 focused host-bridge tests; Angular AOT; Chrome real browser receipt /tmp/tanit31-deadline-browser.js… (2) 26 focused host-bridge tests cover bootstrap/response/body stalls, recovery, long analysis, token refresh, Live handshake cancellation; /tmp/tanit31-deadline-b… — Independent exact-head approval for 74c0cb57bbe67993b87dbd571c4edb1a7a2e7868 integrated in 0150ebc0a09b789186aeaa79f6603acff6df390f; CI 46575376394 SUCCESS; 26 focused tests, AOT and real Chrome 30.041s recovery; no material issue.
- shipped-in: `0150ebc0a09b`

### S4 — Evitar identidad compartida en colecciones de proyectos distintos
- **Status**: done
- **DependsOn**: [S3]
- **Files**: `packages/core/helpers/collection-identity.helper.ts`, `packages/contracts/interfaces/core/helpers.interface.ts`, `packages/core/domain/collection-builder.service.ts`, `packages/core/discovery/generation.pipeline.ts`, `packages/core/exporters/postman.exporter.ts`, `packages/cli/commands/generate.script.ts`, `packages/cli/commands/push.script.ts`, `tests/core/collection-identity.helper.spec.ts`, `tests/core/exporters/postman-universal.spec.ts`, `tests/e2e/concurrent-projects.test.ts`, `tests/cli/remaining-command-branches.spec.ts`, `README.md`, `docs/API.md`
- **Gate**: type
- acceptance:
  - "Distinguir dos proyectos homónimos mediante una identidad estable de proyecto. Mantener resultados repetibles cuando se analiza el mismo proyecto y documentar el comportamiento de Windows y WSL, tras moverlo y sin identidad persistida."
  - "Preservar una identidad explícita ya guardada. Verificar compatibilidad de artefactos existentes y que una exportación o sincronización de proyecto distinto no reutiliza la colección anterior. Incluir pruebas de integración que justifiquen cualquier cambio de archivos adicionales."
- review-state: done
- review-implementer: openai-gpt-6.2-sol
- review-reviewer: openai-gpt-5.6-luna
- review-log: approved by openai-gpt-5.6-luna — verified at 041a7a39c8b4, validate exit 0 and tests 79/79 claimed, no recorded run cited; acceptance 2/2: (1) CI 47420886466 ci-summary SUCCESS; /tmp/tanit-dec4-s4-proof-after-audit.json; /tmp/tanit-dec4-s4-focused.log 79/79; /tmp/tanit-dec4-s4-native.json. (2) CI 47420886466 coverage/desktop/package/audit; native Windows/WSL homónimos, raíz trasladada, repetibilidad e ID explícito portable en /tmp/tanit-dec4-s4-nativ…
- shipped-in: `041a7a39c8b4`

### S5 — Verificar fidelidad del OpenAPI 3.1 anunciado
- **Status**: review
- **DependsOn**: [S4]
- **Files**: `packages/frameworks/scanners/openapi.scanner.ts`, `tests/frameworks/openapi-scanner.spec.ts`, `new:tests/e2e/openapi-31-roundtrip.test.ts`, `docs/CLI.md`
- **Gate**: e2e
- acceptance:
  - "Medir con fixtures la ida y vuelta de operaciones, referencias y esquemas JSON declarados. Conservar los elementos soportados e indicar las limitaciones cuando se perdería información significativa."
  - "Registrar la matriz del subconjunto probado y mantener intacta la importación 3.0. Evitar anunciar equivalencia completa con JSON Schema 2020-12 mientras quede fuera del conjunto comprobado."
- ledger: {"activeMs":266000,"agent":"minimax-m3.1-flash","at":"2026-12-06T17:53:14.384Z","generation":1,"models":[{"model":"minimax-m3.1-flash","role":"primary"}],"outcome":"accepted","phase":"implement","unit":"wip/minimax-m3.1-flash/implement/a00022-S5-g1/openapi-31-fidelity","wallMs":2466384}
- shipped-in: `a8bceeafcf10`
- review-state: in_review
- review-implementer: minimax-m3.1-flash

### S6 — Consolidar configuración de entornos y documentación pública
- **Status**: pending
- **DependsOn**: [S5]
- **Files**: `packages/core/domain/environment-builder.service.ts`, `tests/core/environment-builder.spec.ts`, `README.md`, `docs/CLI.md`
- **Gate**: type
- acceptance:
  - "No fabricar hosts Dev o Staging inválidos para direcciones locales, IPs o hosts sin configuración comprobada. Mantener overrides explícitos y marcar valores de ejemplo cuando se expongan."
  - "Alinear ayuda y documentación con el registro del CLI mediante generación o una comprobación de paridad, retirando el conteo literal erróneo. Revisar únicamente las garantías de la minor anunciada."

### S7 — Certificar el candidato y decidir canal antes del PR a main
- **Status**: pending
- **DependsOn**: [S6]
- **Files**: `docs/BETA.md`, `docs/RELEASE.md`
- **Gate**: e2e
- acceptance:
  - "Registrar en el mismo SHA los recorridos abrir backend, inspeccionar operación, comparar frontend/backend, exportar, volver a abrir y recuperar estado. Probar CLI en WSL, web con recarga y Windows nativo con su sidecar. Incluir monorepo y origen ausente o acotado."
  - "Verificar x00137 y x00138, pruebas de transporte y exportación remota simulada, controles de escritorio y artefactos. Indicar cuáles plataformas pasan y qué límites y bloqueos quedan, incluidos s00001 y x00133."
  - "Preparar changelog desde la última publicación y ejecutar los controles de promoción en el candidato. Usar el canal beta de la siguiente minor si el recorrido se certifica; si conserva fallos en su alcance anunciado, sostener el canal alfa y registrar el alcance verificable antes de cualquier PR a main."

## acceptance

- Los recursos estáticos se sirven byte a byte con MIME correcto. Solo la página HTML recibe el token y su CSP existente. Las recargas de rutas Angular y la separación de errores y recursos ausentes se conservan. El ejecutable autocontenido resuelve su navegador desde el manifiesto embebido y conserva el confinamiento real para carpetas externas.
- Usar el confinamiento de rutas común y comprobar el destino real antes de leer. Validar que un destino no permitido se rechaza, sin leer datos externos, con fixtures controlados e inmovilizados. Un archivo legítimo bajo raíz y la página raíz siguen sirviéndose.
- Mapear los parámetros RPC inválidos a HTTP 400 y el método inexistente a 404, conservando el cuerpo JSON-RPC. Ejecutar las pruebas reales del servidor y no sustituir la validación del token y origen.
- Buscar entornos y colecciones del workspace solicitado según el parámetro oficial y actualizar por UID únicamente si la coincidencia por nombre o ID, respectivamente, es inequívoca. Con coincidencia duplicada o destino no verificable, mostrar error y evitar un PUT. La actualización requiere seleccionar workspace; una creación inequívoca puede usar el predeterminado.
- Pruebas deterministas con dos workspaces, nombres de entorno e IDs de colección repetidos, creación en el workspace correcto, coincidencia inequívoca y ambigüedad incluso entre páginas de colecciones. No depender de credenciales de una cuenta real.
- Fijar un plazo finito diferenciado para operaciones interactivas y escaneo largo, incluyendo la obtención de token y el consumo de respuesta. Usar 5 segundos para el arranque y el selector de carpetas, 30 para operaciones interactivas y 120 para operaciones de análisis o escritura larga. Reutilizar la gestión de errores y conservar el flujo recuperable y traducido.
- Probar desconexión, respuesta detenida, recuperación, ejecución normal de escaneo y el canal Live con su política de streaming conservada.
- Distinguir dos proyectos homónimos mediante una identidad estable de proyecto. Mantener resultados repetibles cuando se analiza el mismo proyecto y documentar el comportamiento de Windows y WSL, tras moverlo y sin identidad persistida.
- Preservar una identidad explícita ya guardada. Verificar compatibilidad de artefactos existentes y que una exportación o sincronización de proyecto distinto no reutiliza la colección anterior. Incluir pruebas de integración que justifiquen cualquier cambio de archivos adicionales.
- Medir con fixtures la ida y vuelta de operaciones, referencias y esquemas JSON declarados. Conservar los elementos soportados e indicar las limitaciones cuando se perdería información significativa.
- Registrar la matriz del subconjunto probado y mantener intacta la importación 3.0. Evitar anunciar equivalencia completa con JSON Schema 2020-12 mientras quede fuera del conjunto comprobado.
- No fabricar hosts Dev o Staging inválidos para direcciones locales, IPs o hosts sin configuración comprobada. Mantener overrides explícitos y marcar valores de ejemplo cuando se expongan.
- Alinear ayuda y documentación con el registro del CLI mediante generación o una comprobación de paridad, retirando el conteo literal erróneo. Revisar únicamente las garantías de la minor anunciada.
- Registrar en el mismo SHA los recorridos abrir backend, inspeccionar operación, comparar frontend/backend, exportar, volver a abrir y recuperar estado. Probar CLI en WSL, web con recarga y Windows nativo con su sidecar. Incluir monorepo y origen ausente o acotado.
- Verificar x00137 y x00138, pruebas de transporte y exportación remota simulada, controles de escritorio y artefactos. Indicar cuáles plataformas pasan y qué límites y bloqueos quedan, incluidos s00001 y x00133.
- Preparar changelog desde la última publicación y ejecutar los controles de promoción en el candidato. Usar el canal beta de la siguiente minor si el recorrido se certifica; si conserva fallos en su alcance anunciado, sostener el canal alfa y registrar el alcance verificable antes de cualquier PR a main.
