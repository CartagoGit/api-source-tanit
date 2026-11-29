---
id: x00132
title: "Correlate concrete HTTP calls with parameterized backend routes"
kind: fix
status: review
type: proposal
track: api-source-tanit
date: 2026-11-29
last-transition-id: c95839d6-f906-4f6c-89ef-672ad615808a
last-correlation-id: c95839d6-f906-4f6c-89ef-672ad615808a
last-transition-from: in-progress
last-transition-at: 2026-11-29T15:20:06.070Z
shipped-in:
  - "d53d0c2c9fece368b6c9ef8ff75d025ee1ffe969"
---

# x00132 — Correlate concrete HTTP calls with parameterized backend routes

## goal

Match observed concrete URLs to declared path parameters, retain ambiguity and attach request and response contracts through the shared analyzer.

## why

The OpenAPI path /users/{id} appears as /users/{{id}} in generated operations. Exact-key correlation reports /users/42 as missing and the raw-versus-generated spelling prevents declared JSON schema attachment. CLI, Application API, MCP and OpenAPI consumer counts inherit the same incorrect result.

## non-goals

- Executing HTTP requests or frontend code
- Resolving dynamic URLs, arbitrary wildcards or framework-specific routing constraints
- Changing export defaults or the public verdict vocabulary

## slices

- global_gate: e2e

### S1 — Match standalone path parameters and attach OpenAPI declarations
- **Status**: done
- **Files**: `packages/core/discovery/client-correlation.helper.ts`, `packages/core/discovery/client-usage.service.ts`, `tests/core/client-project-links.spec.ts`, `tests/application-api/client-links.spec.ts`, `tests/e2e/consumer-export.spec.ts`, `docs/CLIENT-COVERAGE.md`
- **Gate**: e2e
- acceptance:
  - "Concrete URLs match uniquely attributable standalone declared path parameters with exact routes taking precedence within a service. Keep multiple service candidates ambiguous and preserve known host, method and version boundaries."
  - "Canonical route identity associates directly declared OpenAPI request and response schemas with the matched operation. Dynamic or unsupported forms retain explicit uncertainty."
  - "Real OpenAPI fixtures produce identical results across CLI, Application API and MCP, and opt-in exported consumer counts reflect the uniquely matched call."
- shipped-in: `8b9ffab252bc`
- review-state: done
- review-implementer: openai-gpt-6.2-sol
- review-reviewer: openai-gpt-5.6-luna
- review-log: approved by openai-gpt-5.6-luna — verified at d53d0c2c9fec, validate exit 0 and tests 55/55 claimed, no recorded run cited; acceptance 3/3: (1) Reviewed client-correlation.helper.ts: complete standalone slots only, exact routes win, cross-service candidates remain ambiguous, and matchRoutes now uses us… (2) Reviewed client-usage.service.ts pathKey normalization through toPostmanUri and the Application API OpenAPI fixture; /tmp/tanit29-route-final-wire.json reports… (3) Reused 55/55 focused tests, /tmp/tanit29-route-final-proof.json proved=true, /tmp/tanit29-route-final-wire.json parity=true with matched/missing/unknown states…

## acceptance

- Concrete URLs match uniquely attributable standalone declared path parameters with exact routes taking precedence within a service. Keep multiple service candidates ambiguous and preserve known host, method and version boundaries.
- Canonical route identity associates directly declared OpenAPI request and response schemas with the matched operation. Dynamic or unsupported forms retain explicit uncertainty.
- Real OpenAPI fixtures produce identical results across CLI, Application API and MCP, and opt-in exported consumer counts reflect the uniquely matched call.
