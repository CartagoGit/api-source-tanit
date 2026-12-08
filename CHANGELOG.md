# Changelog

## 0.4.0 (2026-12-07) — The frontend that consumes the API, and the backend that serves it

This release turns Tanit around: it reads the frontend that consumes the
API and compares it with the backend that serves it. The CLI gains three
commands for that and the application gains two screens. The rest of the
cycle closes what the alpha left open: the native Windows application
opens with a command, the MSI installer accepts versions with a label and
the bot that approves the PRs works again.

### Client consumption

- `apisrc client-usage` reports the HTTP calls Tanit can demonstrate in
  the frontend code, with the file and the line.
- Calls of `fetch`, Axios, `XMLHttpRequest`, Angular's `HttpClient`,
  AngularJS's `$http`, jQuery and Vue are recognized.
- A concrete call now matches a parameterized route: `/users/42`
  matches `/users/{id}`.
- With `--backend-root` the report separates the calls that match from
  the ones that do not, from the ambiguous ones and from the unknown
  ones.
- The operations without a confirmed consumer are listed apart from the
  ones that do have one.
- `apisrc client-candidates` lists the frontend folders or the backend
  services as JSON.
- `apisrc client-links` compares a set of frontends and backends chosen
  by hand in a single plan.
- The application adds a consumption screen: the observed calls, where
  they are and the unresolved cases.
- A second screen links frontends with services; a route that matches
  several services stays ambiguous.

### Command line

- The binary dispatches 15 commands. Three are new: `client-usage`,
  `client-candidates` and `client-links`.
- The identity of the service is kept when the same project is opened
  from Windows and from WSL.
- `push` refuses to update a Postman environment that belongs to
  another one.

### Exports

- The OpenAPI document can carry `x-tanit-consumers`: the calls that
  match and the frontend roots, per operation.
- The OpenAPI 3.1 request and response schemas are no longer dropped
  from the document.
- The `webhooks` are declared as a limitation: the document does not
  claim to read them.
- `push` only updates an environment when it is bound to this project:
  `--environment-link=<name>=<uid>`.
- The binding is remembered per workspace in
  `.tanit/postman-bindings.json`.
- Two different UIDs for the same environment stop the push before
  anything is written.

### Desktop and web interface

- The desktop sidebar is grouped into four sections: inspect, produce,
  observe and preferences.
- Every export leaves a revision on disk; two revisions can be
  compared, exported again or restored.
- The revisions live in `~/.tanit/history/<project>/`, one per file,
  and they outlive the session.
- A help screen lists the keyboard shortcuts and opens the issue
  tracker to report a problem.
- The command palette opens with Ctrl+K (Cmd+K); `?` opens the help.
- The language and the theme are stored; the theme follows the system
  until one is chosen.
- The motion honors `prefers-reduced-motion`.
- Searching for a folder in the browser explains the missing local
  service and recovers the controls.
- `bun run ui:binary:windows` opens Tanit's native window next to its
  engine.
- The MSI installer accepts versions with a label.

### Integrations

- The DelendAI MCP exposes `delendai_tanit_client_candidates` and
  `delendai_tanit_client_links`.
- The MCP and the CLI produce the same report; the paths are relative to
  the workspace of the server.
- Tanit uses the canonical `DelendAI:api-source-tanit` registration and
  aligns its guard and its catalogue with the stable release, with no
  version pinning.

### Validation and release

- `cross-spawn`, `tar` and `ws` are updated: the Windows advisory and
  the minor audit one are closed.
- The reference lint stays read-only against the stable DelendAI.
- The workflow that the approval bot runs is the one of the default
  branch, and the gate checks it.
## 0.3.0-alpha.1 (2026-11-21) — First try of the portable application

This alpha makes it possible to try the evolution of Tanit. The GitHub
release includes the self-contained CLI and its web interface. The native
Windows application can be tried with the development portable build.

### Desktop

- `bun run desktop:portable:windows` generates
  `dist/desktop/windows/Tanit.exe` next to its `apisrc.exe` engine. The
  window starts without a console, lets you select a project and carries
  the Tanit logo in the executable.
- WebView2 loads the Angular styles and lets you change the theme with
  the content security policy active. The same Angular build serves the
  web interface.
- The native build includes its dependencies from a clean checkout. CI
  verifies the installers on their platform and computes the size of
  the macOS image from the packaged application.

### Exports

- When the format, the destination or the project changes, the preview
  and the approval are recalculated for the current selection. A late
  answer from an earlier selection can no longer enable the export.

### Integration and validation

- Codex resolves the project from the thread directory with the
  `DelendAI:api-source-tanit` registration, with no version pinning.
- The scoped Angular changes run the app checks. The promotion to
  `main` keeps the full validation.

## 0.2.0 (2026-11-20) — Tanit in the browser and in a single executable

This 0.x version is distributed as a GitHub prerelease. The executables
include the CLI and the Angular interface. The certification and
distribution of the desktop installers stay in their own cycle.

### Web interface and user experience

- The picker opens projects from the browser with a pasted path or
  through the backend's folder browser. An invalid path keeps the open
  project and shows the error.
- The browser gives priority to the search and the operations. The
  advanced filters can be opened and cleared, and the old answers do not
  overwrite the result of the last filter. The menu folds in small
  windows.
- The sections have their own URL. Reloading recovers the active
  project of the tab and the browser history lets you go back to the
  previous view.
- The preview and the export use the same file plan. The picker chooses
  the destination and the planner checks whether it is inside the
  project with the semantics of the host system, also on Windows.
- The name, the favicon and the icons use the Tanit brand. The CLI
  shows an ASCII version of the symbol in `--help`.

### Build and run

- `ui:dev` serves Angular from the sources, with automatic reload and
  the real Application API. `build:web` generates `dist/web/browser/`
  with the `.htaccess` for the Angular routes on Apache.
- `build:binary:linux`, `build:binary:windows` and the `ui:binary:*`
  commands write the executables into `dist/`. The Windows binary
  includes the native Tanit icon and can be run from WSL.
- The publishing build compiles Angular once and embeds it into the
  Linux x64 and arm64, macOS Intel and Apple Silicon, and Windows x64
  executables. `apisrc ui` serves the app from the executable itself.

### Analysis, contracts and export

- The interface, the CLI and the MCP integration share the catalogue of
  operations, the preparation of exports and the persistent history.
  The exports and the history of the web reflect what was written on
  disk.
- Tanit discovers existing Swagger and OpenAPI documentation, reconciles
  it with the code and keeps the provenance of every datum. The
  discrepancies stay visible. Reading declared remote documentation
  requires an explicit action and keeps the local analysis if the read
  fails.
- The detection of Express router mounts and Laravel resource routes
  improves, as does the attribution of OpenAPI references and the
  deduplication of operations. OpenAPI keeps the trailing slashes of the
  HTTP routes on Windows.
- The sessions group concurrent rescans, update the live state through
  the shared API and release their subscriptions on close. The CLI
  keeps the clean JSON output while reporting the coverage separately.

### Integration and validation

- VS Code, Codex and the MCP configuration use the
  `DelendAI:api-source-tanit` registration, with no version pinning. The
  integration is optional to run Tanit.
- The local validation and the CI one share a plan that picks the
  affected tests when there is verifiable coverage and keeps the full
  validation for builds, promotions and global scope changes.
- The proposal index, the removal of integrated references, the Rust
  packaging and the verification of separate signatures were fixed.

The [full history between versions](https://github.com/CartagoGit/api-source-tanit/compare/v0.1.0-alpha.2...v0.2.0)
includes the product, documentation and maintenance commits.

## 0.1.0-alpha.2 (2026-11-02) — The release with real binaries

`alpha.1` was published without a single attached executable. This
version fixes that and the two things that left `main` red on the day it
was promoted.

- **The binaries are attached.** The publishing workflows listened to
  the `release` event, and the events fired by `GITHUB_TOKEN` itself do
  not create new runs: the release was created fine and nobody attached
  anything — an invisible failure. Now the workflows are triggered
  **with the tag**, which is what really exists when a version is cut,
  and the release carries the four `apisrc` executables and the desktop
  installers.
- **The promotion is with a merge commit.** `alpha.1` reached `main` with
  a squash, and a squash flattens the history: the commits that
  `lint:proposals` audits stop being ancestors of `HEAD` and the branch
  was left red with 166 unreachable references. The policy already
  declared `mergeMethod: "merge"`; now the promotion respects it, and
  the protection gate checks **both** branches — the integration one
  and the release one — instead of only `develop`.
- **The bot merges on its own.** The auto-approval workflow approves the
  pull requests of this repository when they pass the validations and
  turns on the auto-merge through REST:
  `github.rest.pulls.enableAutoMerge` does not exist in the Octokit
  version that `github-script@v7` brings, and the merge is asked with a
  merge commit because a squash would flatten the history again.

## 0.1.0-alpha.1 (2026-11-01) — The first alpha of Tanit

Tanit discovers your API **in the code** and exports it: a Postman
collection, an OpenAPI document, a Bruno workspace, a HAR, a cURL. It
reads Express, Fastify, NestJS, Django, FastAPI, Flask, Gin, Fiber,
Hono, Ktor, Laravel, Rails, Phoenix, Actix, Rocket, Spring Boot,
Symfony, GraphQL, gRPC, WebSockets, SSE, AsyncAPI, tRPC, ASP.NET and the
OpenAPI specifications.

This is the **first version that comes out of this repository**, and it
is an **alpha**: until now the tool only existed as a checkout. An alpha
says "this breaks and you have to try it", so the number is not `1.0.0`
but `0.1.0-alpha.1`, and the release comes out marked as a prerelease.
It is distributed in the GitHub release, not on npm.

### The desktop app

- **The interface is a real app** (f00017). It replaces the single-file
  monolith with a *standalone* Angular application: components with
  signals, three files each (`.ts`, `.html` and `.scss`), and a shell
  with grouped navigation, command palette and native folder picker.
- **It speaks three languages** — English, Spanish and French — and says
  so in **Settings**. The change is visible immediately, without
  reloading, and the document declares its `lang` for the screen
  reader.
- **Export Center** with preview: it says which files would be written,
  how much they weigh and whether any of them would overwrite what is
  already there, before writing anything.
- **Endpoints Explorer** with combinable filters and detail per
  transport: HTTP, gRPC, WebSockets, SSE and GraphQL.
- **The history persists** on disk. Every export leaves a revision with
  its hash; two revisions are compared, one is exported again and
  another is restored. A revision outlives the session that created it.
- **The Postman key** is stored in the system secure store (Keychain,
  Credential Manager or Secret Service) and in the browser it only lives
  in memory, for as long as the session lasts.

### The CLI and the API

- **Twelve commands**: `generate`, `inspect`, `list`, `check`,
  `validate`, `sync`, `push`, `watch`, `history`, `summary`, `ui` and
  `doctor`. The ones that can be done without a terminal are done
  without a terminal.
- **A single scan per project.** Opening a project opens a session with
  an immutable snapshot; the views — endpoints, services, history,
  export preview — are derived from it instead of scanning again.
- **`--framework`** for when the detection cannot get it right: a
  monorepo, an alias in the `package.json` or a generated manifest.
- **Honest authentication**: OAuth2, API key and whatever the code
  really declares. What has not been checked is said not to have been
  checked.

### The exporters and the frameworks

- **Six formats from the same endpoint catalogue**: Postman, OpenAPI
  3.1, Insomnia v4, Bruno, HAR and cURL. They come out of the same
  scan, so they cannot disagree with each other.
- **Schema inference** from the code: TypeScript DTOs, Pydantic,
  FormRequests, Zod, Joi, Marshmallow and JSON Schema.
- **Response inference** from the handlers, the signatures, the
  decorators and the explicit annotations.
- **Automatic assertions** and derived documentation in the collection.

### The core

- **Scanning engine over the AST**, not over regexes: the symbol graph
  resolves the routes that are imported in another file, and the
  LanguageIR understands `this.router.get`, the aliases and the
  re-exports.
- **Bounded concurrent scanning** and diagnostics that separate *not
  detected* from *detector broken*.
- **No half-written output**: everything is written with a temporary
  file and `rename`, and `generate` is a transaction — it writes nothing
  before validating that there are endpoints.
- **Strict TypeScript in every section**, with
  `noUncheckedIndexedAccess`.

### The infrastructure

- **CI split into parallel jobs** with a `ci-summary` that summarizes
  the result, and `develop` protected by that check.
- **A single command says whether the repo is healthy**: `bun run
  validate` (typing, ~40 gates, the whole suite, the 25 examples and
  the benchmarks).
- **Versioning by channels**: alpha, beta, rc and stable. The version
  prefix decides the channel, and the channel decides whether the
  release is marked as a prerelease. The version lives in three files
  and a gate says whether they disagree.
- **`develop` is where the work happens, `main` is where a version
  ships**: every PR from `develop` to `main` cuts a version.
- **Publishing from CI**: pushing a tag on top of `main` creates the
  release — with the notes that come from the CHANGELOG — and the
  self-contained executables are attached.
- **Desktop release per platform** with signing, notarization,
  verifier and SBOM, ready for when there are Apple, Microsoft and
  GnuPG credentials.

### The rename

Brand rename (track: `export-to-postman` → `api-source-tanit`). Full list:

- Brand: "Export to Postman" → **Tanit**, tagline "API Source Discovery".
- npm package: `api-source-tanit` (no scope).
- Repository: `github.com/CartagoGit/api-source-tanit`.
- CLI bin: `apisrc` (was `expostman`).
- Plugin: `delendai_tanit`; qualified tools: `delendai_tanit_*`.
- Output dir: `tanit/` (was `export-to-postman/`).
- Config dirs: `~/.config/tanit/`, `~/.tanit/` (was `…/expostman/`, `~/.expostman/`).
- Project dotfile: `.tanitrc.json` (was `.expostmanrc.json`).
- Env vars: `TANIT_*` (was `EXPOSTMAN_*`).
- Tauri app: **Tanit** (`productName`), identifier `dev.cartago.tanit`.
- Sidecar binary: `apisrc-<target-triple>` (CLI bin), wrapping the app **Tanit**.
- Postman `creator.name`: `"tanit"`; Insomnia `__export_source`: `"tanit"`.

Proposals historical (`p00001`–`p00043`, `x00001`–`x00025`, `a00001`–`a00016`, etc.) keep `track: export-to-postman` as archaeology — links to the old name in markdown are stable. See [`b00001`](docs/delendai/proposals/done/breakings/b00001-rebrand-tanit-el-proyecto-pasa-de-export-to-postman-a-tanit-api-source-discovery.md).

### Features

- lint:secrets and lint:sast as gates of their own, and audit in CI (p00038) (`f3359e3`)
  S1 was already there: bun audit gives 0 vulnerabilities. S3 and S4 are done as lints of their own and not with secretlint/semgrep, for two reasons.
- export to OpenAPI, Insomnia, Bruno, HAR and cURL (p00032) (`cbb62ed`)
  The five formats come out of the SAME endpoint catalogue as the Postman collection, so they cannot disagree by having scanned each one on its own. The IExportTarget contract returns a list of artifacts and not a string because Bruno is not a file: it is a tree of folders with a .bru per request, which is exactly its grace.
- expostman watch — regenerate on save (p00036) (`b59ca63`)
  This is not "put an fs.watch there and regenerate". The tool WRITES INSIDE what it watches: the collection goes to <project>/export-to-postman/, which hangs off the watched root. A watcher that does not take that into account sees its own write, regenerates, writes, is seen again — and never stops. It is the same shape of infinite loop that took a whole WSL session in this repo by force.
- assertions in every request and derived documentation (p00031) (`1eae4d9`)
  Measured before: of the 17 requests of the Laravel example, 3 carried a script — login, refresh and logout, that is S1, which was already done. The other 14 checked nothing. Now 17/17.
- the auth block comes out of what the API does, not out of a constant (p00039) (`6dca15a`)
  The auth of the collection was written by hand, with no condition at all:
- p00042 closed — say the framework from the CLI, the assistant and the plugin (`6417fd2`)
  S2 and S3 of p00042. When the detection by manifest cannot get it right — monorepo, aliased dependency, manifest generated in the build — the three paths now accept you telling it.
- Rails, Phoenix and Ktor — 19 frameworks, p00029 closed (`d89ac41`)
  The three are "declarative": the routes live in a file, not spread across the code. That makes them reliable to read, but they share a trap that has to be solved well.
- Rust scanner and --framework for when the detection cannot get it right (`476c2cc`)
  RUST (Actix-web and Rocket) in a single scanner: the two declare the routes the same way, with an attribute macro on top of the handler. Separating them would duplicate the same parser to change two lines of detection.
- add Rust support with Actix-web and Rocket scanners (`1397e54`)
- **fiber**: Go scanner, and lint of the infinite loop that brought the machine down (`d63871c`)
  Fiber copies the Express API but in Go. The Gin scanner is not reused because the differences are not cosmetic: Fiber groups with `app.Group("/api")` returning a chainable router, and its tags are `validate:"..."` (go-playground/validator) instead of Gin's `binding:"..."`.
- **hono**: scanner of its own, and fix of a bug in the shared zod parser (`9fe1c71`)
  Hono is the framework of the edge runtimes (Workers, Deno, Bun). It looks like Express, but two things break a scanner written for Express:
- **fastify**: scanner of its own that reads its JSON Schema (p00029 S1) and plugin in delendai_expostman (`ed4a7eb`)
  Fastify was picked up by the Express scanner, which recognized it by syntactic resemblance and lost the whole schemas. And that is throwing away the best source a scanner can have: Fastify declares the schema INSIDE the route itself, and it is JSON Schema, that is exact types instead of inferred ones.
- **bin**: launchers per ecosystem, reimplementing nothing (p00022) (`b84b0f6`)
  bin/expostman (POSIX), bin/expostman.ps1 (Windows) and bin/wrappers/ with Python and PHP. Go, Gradle and Make are documented as one line in their build file, which is all they need.
- **paths**: registry of the repo paths and lint that forbids counting ".." (`5a0148c`)
  Writing resolve(__dirname, "../../..") ties a file to its depth in the tree. As soon as it moves, the constant points somewhere else AND DOES NOT FAIL: a wrong path does not throw, it simply finds nothing.
- **naming**: expostman as canonical bin and the plugin under plugins/delendai (p00025) (`28e662e`)
  There were three names at once and none of them said which was the right one: postman-from-routes, postman-exporter and export-to-postman.
- **output**: write into export-to-postman/ and not into somebody else's build/ (p00041 S1) (`c98a2c5`)
  The output went to `${projectRoot}/build/`. build/ is not just any folder: it is the default output of Gradle, of Maven with certain configurations, of many Go projects and of half the world of Makefiles. We were mixing our collections with the build artifacts of whoever uses the tool, in a folder that their `clean` wipes whole.
- **examples**: example-laravel and name parity across the 12 frameworks (p00023) (`6dd338c`)
  There was an example of eleven frameworks and not of the one that started the project. The empirical gate goes from 11/11 to 12/12.
- add proposal documents for multi-format export, intelligent payload inference, and asynchronous I/O engine optimization (`58a680a`)
- **cli**: English, `push` to Postman and interactive assistant (`e66cbca`)
  Three things the user asked for so that people from any country can use it without memorizing flags.
- **pipeline**: unify the generation + empirical gate and lint of tools (`38991e5`)
- **aspnet**: detect .NET 6+ minimal APIs (`8e6f102`)
  `app.MapGet("/users", …)` in `Program.cs` is the default form since .NET 6 — what `dotnet new webapi` generates — and nothing covered it. A modern ASP.NET project that did not use controllers produced an EMPTY collection.
- **flask**: real bodies from Marshmallow and Pydantic (`669b0b9`)
  Flask was the only framework without validation rules: its provider was a stub with `supports: false` that returned `[]`, so the 14 endpoints of the fixture got bodies invented by the heuristic inference.
- **cli**: self-contained binary per platform (p00010) (`3ef9bb0`)
  `bun build --compile` produced an executable that **did not work**:
- **package**: leave the package ready to publish and verify it installed (p00008) (`b8a39b6`)
  The documentation I wrote promised `bun add -g @postman-exporter/cli`, but the package **is not on npm** (404). The documented commands did not work.
- **auth**: the authentication folder is emitted first (p00015 S4) (`b0bb0f4`)
  It is the first place you have to go after importing: without running the login no other endpoint answers. In alphabetical order it was hidden in the middle of the list (in flask it came out after Users and Orders).
- **auth**: working login and persistent token in Postman (p00015) (`795c6d8`)
  The auto-token existed but did not activate in ANY project. Measured over the 11 examples before the change: 11/11 with `auth: bearer`, 7/11 with a detected login endpoint, **0/11 with the script that stores the token**. That is why it had to be pasted by hand in every session.
- **postman**: stable identity of collection and environment (p00014) (`8cd3b0c`)
  `_postman_id` was `crypto.randomUUID()`, evaluated on every run. Postman uses that field to decide whether an import UPDATES the collection or CREATES another one, so every regeneration left one more copy in the workspace. The environments had the same problem.
- **gate**: self-contained `bun run validate` + lint of tools (p00018, p00011) (`c46e7f6`)
  The declared `validationCommand` of the project was `bun run check`, which fails in a clean clone:
- **scanner**: add comprehensive tests for ASP.NET, Django, Express, FastAPI, Flask, Gin, NestJS, Next.js, OpenAPI, Spring Boot, and Symfony scanners (`b8804ee`)
- **smoke**: add mini fixtures + expected.json for 7 missing frameworks (`f544787`)
  The postman_exporter_test tool now runs smoke tests against all 12 frameworks instead of just 5. Each mini fixture contains the minimum code for the scanner to detect the framework and parse 4-5 routes, and the expected.json records the exact ParsedRoute.uri values that the scanner emits (before toPostmanUri conversion).
- **scanner**: add Gin, Spring Boot and ASP.NET comprehensive fixtures with 30 passing tests (`682fca3`)
  - Gin: implement BindingProvider with json tag + binding:'required,email,oneof'. Find routes in cmd/, pkg/, internal/. Match structs to URI heuristically. - Spring Boot: implement BeanValidationProvider with jakarta.validation.constraints. Detect @RequestBody @Valid <DtoType> in controllers. Parse DTOs from other files. - ASP.NET: implement DataAnnotationsProvider with [Required], [EmailAddress], [StringLength], [Range], [RegularExpression]. Detect [FromBody] <DtoType>.
- **scanner**: laravel Route::resource + where() expansion (p00001 S1) (`2c26624`)
  Closes the 11-route delta that motivated the slice: the Laravel scanner used to skip Route::resource and Route::apiResource silently, and ignored the where('field', 'regex') constraint that disambiguates routes with the same shape.
- **summary**: in-process summary helper + script + shared scanner registry (p00001 S2) (`d7f1de2`)
  Drops the 'run generate --inspect and parse stdout with regex' hack in the summary tool. Replaces it with a direct in-process call to a new summarizeProject() helper that returns structured IProjectSummary data.
- **smoke-tests**: add mini fixtures and expected outputs for Django, Express, FastAPI, Laravel, and Symfony (`cf802f5`)
- **test**: add test tool registration and integration tests (`7a96572`)
- **scanner**: django-comprehensive fixture + 16 e2e tests (`de324b1`)
  Adds a Django DRF fixture covering 18 endpoints across 3 apps (users, orders, auth) and ships all 16 e2e tests covering detection, serializer resolution and edge cases.
- **scanner**: comprehensive fixtures + e2e tests for Express, NestJS and Symfony (`cd078fd`)
  - express-comprehensive fixture (zod + Joi + nested schemas + enums) - nestjs-comprehensive fixture (DTO classes with class-validator) - symfony-comprehensive fixture (YAML routes + PHP #[Route] attributes) - toPostmanUri now handles Django-style <int:id> / <str:slug> / <id> params before falling through to Express :param and Laravel {param} - symfony.scanner: parseSingleController now extracts class-level #[Route('/prefix')] prefix and applies it to method routes - nestjs.scanner: NestJsClassValidatorProvider resolves referenced DTO types via the controller's imports before falling back to inline decorators
- add comprehensive FastAPI and Symfony fixtures with OpenAPI support (`1e3373c`)
  - Created FastAPI project fixture with dependencies in pyproject.toml - Added comprehensive OpenAPI specification in YAML format - Implemented Symfony project fixture with console entry point and composer.json - Defined routes for health check, authentication, user, order, and pet management in Symfony - Developed controllers for handling authentication and CRUD operations for users and orders - Introduced smoke tests and JSON comparison helpers for testing framework - Added fixture management utilities for creating and cleaning up temporary test directories - Implemented a scanner runner to execute the full scan and generate process for fixtures
- **scanner**: add OpenApiScanner and SymfonyScanner implementations (`70e13e7`)
  - Implement OpenApiScanner for detecting and parsing OpenAPI specifications in various formats (JSON/YAML) from common project directories. - Introduce SymfonyScanner for detecting Symfony projects and parsing routes defined in YAML and PHP attributes. - Add validation support for Symfony attributes using SymfonyAttributesValidationProvider. - Enhance route scanning capabilities for both OpenAPI and Symfony frameworks.

### Fixes

- OpenAPI in YAML (rectified), and a GET that came out with requestBody (`32a734f`)
  I rectify the decision of the previous commit. I emitted JSON out of fear of the YAML scalar rules: a `descripcion: si` without quotes is a boolean, and a failure like that corrupts the document silently. On coming back to it, the safe form turned out to be trivial — quote EVERY string. A string in double quotes is a string and no YAML rule applies to it; the numbers and booleans go without quotes because that is what they are in the source data. The escaping is delegated to JSON.stringify, which is identical to that of the YAML double quotes and is the part where a failure of our own would be harder to see.
- the NestJS DTOs never gave a field, and three other bugs (p00034) (`5b1e332`)
  Measured before touching anything: 64/74 write endpoints with a body (86%). Now 70/74 (95%), and the 4 that remain are logouts — which carry no body because a logout receives nothing.
- p00027 closed — S4 is retired with evidence, not taken for granted (`44f9322`)
  S4 proposed replacing the `../../../../../` of the plugin with a package dependency. It was tried and it was measured:
- noUncheckedIndexedAccess in every section (p00043) (`a8ee98f`)
  tsconfig.base.json says that no section relaxes its rules, and yet the one that matters most here was missing. `strict` does NOT include it: without it `array[i]` types as T even if the index is out of range, and `match[1]` as a string even if the group did not match.
- **docs**: lint that prevents the documentation from lying (`6864e8d`)
  Audit of the documented commands, running them for real. The 6 CLI subcommands work, but two references carried broken commits:
- **body**: the `update` ones came out without an example, and 60 quality tests of the collection (`c1a15f1`)
  Auditing the generated collection of the Laravel example came out that `PUT /api/users/{{id}}` carried no body, having its FormRequest rules for `name` and `age`.
- **scan**: a cycle of links left the scan blind, and other audit bugs (`9a6a1b2`)
  Audit by behaviour, not by reading: the CLI was given weird projects and what it did was looked at.
- **quality**: 135 dead declarations out and noUnusedLocals in the gate (p00037) (`b1774f5`)
  The 14 findings of the audit, closed.
- **summary**: same path as generate, and safe pipeline under concurrency (`2af8607`)
  Found using the MCP itself: `summary` said 7 endpoints for examples/example-laravel and `generate` produced 18. The contract of summary is "this is what you are going to get if you generate", so a summary that does not anticipate the generation is useless to decide anything.
- **dx**: sweep of the editor warnings (p00026 S3+S4) (`d766c2a`)
  S3 was solved by another path than the expected one. The proposal wanted to put plugins/ in the include of the root tsconfig, and warned that it would collide: the plugin compiles with the real @types/node while the rest of the repo uses the hand-written declarations of contracts/postman.d.ts, and the two sources collide in spawnSync and in Bun.
- **deps**: zero vulnerabilities regenerating the lockfile (`fb984d4`)
  `bun audit` gave two moderate ones and both were staleness of the lockfile, not real dependencies:
- **discovery**: scan every framework that recognizes the project (p00024) (`13f8240`)
  A hybrid repo — an inherited Express serving the old API while the new routes are written in Next.js — is a real and frequent shape of API, and the pipeline treated it badly: the orchestrator scored both detectors, kept the one with the highest score and threw the other away.
- **plugin**: the plugin as an independent project and its contract with the CLI (p00027) (`160365d`)
  The plugin is a package of its own that delendai loads in its process, but it was treated as one more folder of the CLI. That had left four things broken at once, all in silence.
- **plugin**: type errors the gate had never seen (p00025 S1+S2) (`2f7b465`)
  `bun run typecheck` uses the root tsconfig, whose `include` does not list `plugins/`. The plugin had always been outside the gate and had 5 errors:
- **scanners**: three bugs that made real projects lose endpoints (`c5f993f`)
  Found by trying project shapes that are not in the fixtures.
- **aspnet**: resolve the body DTO per endpoint, not per file (`c05a0f9`)
  `AspNetDataAnnotationsProvider` looked for the first `[FromBody] X` of the WHOLE file. In a controller with several endpoints, all of them received the DTO of the first one: in the fixture, `PATCH /orders/{id}/status` came out with the fields of the order creation.
- **types**: declare mkdtemp, rm, node:os, Bun and Response (`a3ac252`)
  The previous commit left `bun run typecheck` red: the packaging validation script uses APIs that the ambient declarations of the project did not cover. The project declares the Node globals by hand in order not to depend on @types/node nor @types/bun, so every new API has to be added.
- make the pipeline reentrant between projects (p00017, partial) (`1289ee8`)
  `paths.service` resolves the project root once per process and caches it. Consequence: generating project A and then B in the same process gave B the configuration and the routes of A. It affected the MCP server, the gate and the test suite, and it was the root cause of the bug of the Laravel FormRequests provider.
- **cli**: `--project-root` produced an EMPTY collection in external projects (`d76d3d5`)
  The main use case of the package — installing it and running it against your API — was broken and uncovered.
- **types**: leave `tsc --noEmit` clean and unify the file walk (`e63d7af`)
  `bun run typecheck` had been failing for a while with 8 errors. None was cosmetic: the one of django.scanner came from an `as unknown as [...]` that lied about the real type of `readdir(..., withFileTypes)` and left `entries` declared as `string[]`.
- leave the suite green by fixing 5 real scanner bugs (`dded88c`)
  The suite came with 9 red tests. None was test noise: each one hid a failure that affected real collections.
- **scanner**: remove the infinite hang of Next.js and deduplicate the parsers (`82c4c25`)
  `NextJsZodProvider` hung the process when scanning any Next.js project that declared a `z.object(`: its local copy of `findAllBalanced` iterated with `exec()` over a regex without the `g` flag, so `lastIndex` never advanced. It affected the whole `bun test` (it never finished) and any real user with a route handler validated with zod.
- **memory**: remove leftover spawn/GENERATE_SCRIPT dead code from run-scanner.ts (`024850c`)
  The previous commit partially rewrote run-scanner.ts but left the old spawn-based runGenerate and runGenerateMetrics implementations at the end of the file (after the new in-process versions). This caused:
- **memory**: eliminate all spawn subprocesses from tests and scripts (`d2fae59`)
  The previous implementation spawned a fresh 'bun' process for every test case via spawn() in run-scanner.ts and test-all.script.ts. With bun test running files in parallel, this could create dozens of concurrent bun processes each loading all 12 scanners + all services, consuming several GB of RAM and crashing the host.
- **test**: actually instantiate the scanner pair in the smoke step (`88c364f`)
  The test.tool registered a step that invoked `scannerPair.projectScanner.resolve()` directly on the *class* returned by the dynamic import, so the call returned `undefined.resolve` and the smoke step always reported 'scanner no disponible' / 'smoke crashed'.
- **runner**: tolerate invalid cwd / missing bun binary (`b329829`)
  runBunSpawnSyncArray used to throw on an invalid cwd or a missing binary, which propagated up to MCP tools as an unhandled exception. Wrap the spawn in try/catch and return a 'failed' result (status:null, error:Error) so the caller can report it as a step with ok=false and an actionable detail instead of crashing.
- **p00013**: plugin boot, zod v4 alignment, namespace contract (`ce6dc37`)
  Server boot was failing with `ReferenceError: NAMESPACE is not defined` in 3 tools of the postman-exporter plugin. Beyond that, the plugin did not typecheck (6 ZodObject vs ZodRawShapeCompat errors, 1 readonly-issues.push error, missing @types/node). All four classes of bug share one root cause: the plugin was pinned to zod 3.23.8 while @delendai/core uses zod 4.4.x, whose ZodRawShapeCompat requires the standard interface (`~standard`, `~validate`).
- **agents**: replace unsupported GPT-5.4 model with MiniMax M3 (`ede6494`)
- **agents**: replace unsupported MCP glob with explicit tool names (`a8276a6`)
  VS Code silently ignores 'mcp-project-delendai/*' in the agents' `tools:` permission list — confirmed by the prompt validator warning "Unknown tool 'mcp-project-delendai/*' will be ignored." Each agent was left with only `read, search` (or `read, search, execute`), unable to invoke the MCP server at all.

### Performance

- parallel reading with a cap, and a benchmark that measures it (p00033) (`6bbf20b`)
  The proposal asked for "≥2× on large projects". Measured before touching anything, two corrections came out.

### Refactors

- **naming**: the plugin and its MCP namespace are named like the project (`b60433c`)
  The project was renamed to export-to-postman but the plugin stayed at postman-exporter, so its tools were registered as `delendai_postman-exporter_generate` while the binary was already `export-to-postman`. Two names for one thing.
- projects/{core,frameworks,cli,ui,plugin} and scripts/{gates,build} (p00020) (`ad962f8`)
  The structure was that of the first version, when this only generated Laravel collections. There was no centre: what the project DOES was spread across three folders of the root, at the same level as docs/ and examples/. And scripts/ had 19 flat files that were three different families.
- container folders in plural (p00041 S2) (`54ddc4e`)
  There were eight folders and two conventions: contract/, helper/, service/ and plugins/src/lib/contract/ in singular; frameworks/, scripts/, tests/, examples/, plugins/, docs/ in plural. Without a criterion, only history.
- **core**: separate the agnostic core from what is specific to each framework (`bb78599`)
  The project said it was agnostic but the core imported the specific stuff: generation.pipeline brought defaultOrchestrator() from the registry, and with it the 12 scanners. Measurable consequence: `service/` could not be compiled, nor tested, nor reasoned about without dragging Laravel, Spring Boot and Gin behind. A core with an edge towards the concrete is agnostic only in the documentation.
- explicit IProjectContext instead of the paths singleton (p00017) (`3fd6137`)
  `paths.service` resolved the project root once per process. The dependency was invisible in the signatures, and that is why the Laravel FormRequests provider could receive `match.projectRoot` and ignore it.

### Documentation

- add proposals for advanced API protocol support and expanded framework coverage, and update project configuration and scripts. (`01d8d19`)
- **p00007**: rewrite with the real split between the two repositories (`53dc58b`)
  The proposal said "publish @delendai/core on npm **and** change the plugins". The first half is not of this repository.
- **audit**: second batch of bugs and final state (0 open proposals) (`c855934`)
- **audit**: final state, 6 new bugs and what is left open (`54ba809`)
- rewrite the usage and Postman import documentation (p00019) (`391924f`)
  The README described the package as "generator … of a **Laravel** project", just like the `description` of the package.json, when it supports 12 frameworks. Whoever arrived looking for Express, Django or Spring Boot concluded that it was not for them. And there was absolutely nothing about installing or about importing into Postman, which is the last step and the one with the most friction.
- **audit**: full audit + 6 new proposals (p00014-p00019) (`a758c22`)
  It gathers the measured state of the repo, the 7 fixed bugs with their root cause, and the separate chapter about why the tests did not detect them (there were tests that asserted the bug as the correct behaviour, and six with `if (!x) return;` that passed in green when the scanner stopped finding the route).
- **proposals**: close p00001 — S1+S2+S3 all shipped (`5f36cf0`)
  Final state:
- **proposals**: close p00002 — architecture pivoted to scanner trio (`a7e0573`)
  The original proposal imagined a single IRouterAdapter with detect()+discover(). Real implementation split the responsibility into three smaller contracts in contract/scanner.interface.ts:
- **proposals**: mark p00003 S2 as done (smoke runner shipped) (`ed06c85`)
  Smoke runner is now wired into postman_exporter_test: it dynamically load service/scanners/<framework>.scanner, instantiates the project + route scanners, runs the scanner against a mini fixture under tests/smoke-fixtures/<framework>-mini/ and diffs the output against the sibling expected.json.
- **proposals**: mark p00003 S1 as done (test tool shipped) (`2b87a84`)
  Implements the slice body that adds the 4th tool to the postman-exporter plugin: postman-exporter_test runs bun run typecheck and bun test tests/e2e/, plus an optional framework smoke step.

### Tests

- vitest with one project per section and a runner by modified zone (`d7b50b1`)
  The suite ran whole with `bun test` and there was no way to ask only for the part you touched. Now there are four sections (core, frameworks, cli, e2e) plus the plugin, each one with its own vitest project.
- cover the 7 modules without direct tests (p00009) (`993b83b`)
  `service/` and `helper/` go from 31/38 to 38/38 modules with their own tests. The 7 that were missing were only exercised in passing by the e2e, so their failures showed up far from their cause.
- collection contract in the 12 e2e and auth flow inside the pipeline (p00016 S3) (`43f560d`)
  `describeCollectionContract` checks over the generated collection what `describeScannerContract` checks over the routes: Postman v2.1.0 invariants, stable id between generations, zero duplicated requests, every `{{variable}}` declared, no empty folders, all the urls starting at `{{baseUrl}}`, bearer auth present, and that the metrics match the emitted requests.
- scanner contract common to the 12 frameworks (p00016 S1+S2) (`be4faff`)
  The 12 suites had a similar number of tests but did not test the same thing, and that is what let the audit bugs pass: only Symfony had a "does not duplicate endpoints" test (written backwards, asserting that it did duplicate), and none checked that `sourceFile` was relative nor that a commented endpoint stayed out.
- **nextjs**: add detection for Pages Router routes in /pages/api/*.ts (`6771b8f`)
- align gin coverage and docs (`108bf58`)
- tighten scanner unit coverage (`f7d4e96`)
- **e2e**: add laravel + nextjs comprehensive fixtures and e2e tests (`cc2ac15`)
  Closes the two missing e2e coverage gaps (laravel and nextjs were the only frameworks with a comprehensive fixture folder or e2e test but not both).
- **postman-exporter**: Flask comprehensive fixture with 7 passing tests (`1bbba3a`)
  Add fixtures and tests for Flask scanner: - app/__init__.py with create_app factory - app/routes.py with @app.route for /health - app/users/__init__.py with users_bp Blueprint (url_prefix=/api/users) - app/orders/__init__.py with orders_bp Blueprint - app/auth/__init__.py with auth_bp Blueprint - 7 E2E tests covering all paths, blueprints, methods, path converters
- **postman-exporter**: Django comprehensive fixture with 16 passing tests (`ec65f20`)
  Add fixtures and tests for Django + DRF scanner: - urls.py with health, includes for users/orders/auth - users/{serializers,views,urls}.py with multiple DTOs - orders/{serializers,views,urls}.py with ListCreate, Retrieve, Update views - auth/{serializers,views,urls}.py with FBV @api_view - 16 E2E tests covering all paths, methods, serializers
- **unit**: add 88 unit tests across 7 service modules (p00001 S3) (`c2f17dc`)
  Implements the vitest baseline called for in p00001 S3. The project uses bun:test (same API as vitest), so the resulting specs are valid in both runners.

### Build

- **mcp**: declare the MCP servers only once, with lint of drift (`dbaeb25`)
  Claude Code and VS Code read different files AND different formats:
- coherent file suffixes with a lint that demands them (p00041 S3+S4) (`a4fb6d0`)
  The repo had a suffix convention written in CONTRIBUTING and nothing that checked it, so there were files that did not follow it with no way of knowing except looking at them one by one.
- typing and lint segmented by section, with lint of boundaries between layers (`9ea795c`)
  The tests already ran by section; the typing and the lint did not. A single tsc over the whole repo passes even when the layers are tangled: as long as the whole program compiles, it does not matter who imports whom.

### Maintenance

- **plugin**: the id of the tsdk setting is js/ts.tsdk (`1cfa141`)
  VS Code renamed the setting; "typescript.tsdk" is no longer the valid id. Verified that the path resolves: projects/plugin/node_modules/typescript/lib exists (typescript is NOT hoisted to the root, so the path relative to the plugin is the correct one).
- retire runtime/, 1231 dead lines (p00021) (`0207c57`)
  runtime/ were three parallel reimplementations of the CLI in Node (290 lines), Python (348) and PHP (593), written for projects that did not want to install bun.
- rename project and binaries to "export-to-postman" (`7755d31`)
- **proposals**: anchor the folder skeleton with .gitkeep (`8217410`)
  git does not version directories: as soon as the last proposal of a state moved to another one, the folder disappeared from the repo and the next one who wanted to use that state was left with nowhere to put it.
- **proposals**: adopt the layout by state of delendai (`b638fc4`)
  The 25 proposals all lived in `ready/`, including the 17 closed ones. `ready/` did not serve to know what was left to do, which is exactly what it exists for.
- close p00003, p00004, p00005, p00012 and p00013 (`5707dcf`)
  Reviewed against the real state of the repo, not against what they said.
- **merge**: unify main and develop into a single line of work (`7d74fa9`)
  main carried all the scanner work (12 frameworks, fixtures, unit/e2e suites) while develop carried the proposals p00004-p00013, CLAUDE.md, CONTRIBUTING.md, the host agents and the project bootstrap. This merge joins both.
- **docs**: project bootstrap + extension-contract superseded (`8f9a28e`)
  Wire the project-specific agent bootstrap chain so postman-exporter follows the same host-appendix pattern that delendai itself uses, instead of being a hand-rolled copy of the universal bootstrap.
- **workspace**: align postman-exporter with delendai host contract (`88e892a`)
  Adopt the canonical cross-project setup from delendai docs/CROSS-PROJECT-SETUP.md and docs/delendai/CROSS-IDE.md so this workspace follows the same host contract as delendai itself.

_8 commit(s) outside the `type: subject` convention, not listed._
