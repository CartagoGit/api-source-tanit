# Tanit

![Tanit · API Source Discovery](assets/images/tanit-banner.png)

**API Source Discovery** — discovers your API from source code, generates
artifacts and syncs with Postman and others. No annotations, no extra
decorators, no need to bring the server up. Point it at the project
directory and out comes a `.json` ready to import.

It detects the framework on its own. It works with **25**:

| Framework | Detects by | Where the bodies come from |
|---|---|---|
| Laravel | `artisan` + `composer.json` | FormRequests (`rules()`) |
| Symfony | `composer.json` with `symfony/framework-bundle` | `#[Assert\…]` |
| Express / Koa / Hapi | `package.json` with `express`, `@koa/router`, `@hapi/hapi` | zod and Joi |
| Fastify | `package.json` with `fastify` | the JSON Schema that goes **inside** the route |
| Hono | `package.json` with `hono` | `@hono/zod-validator` |
| NestJS | `package.json` with `@nestjs/core` | `class-validator` in the DTOs |
| Next.js | `package.json` with `next` | zod in the route handler |
| tRPC | `package.json` with `@trpc/server` | the shape of the route: `query` → GET, `mutation` → POST |
| GraphQL | a `.graphql` with `type Query` | the schema: one request per operation |
| FastAPI | `requirements.txt` / `pyproject.toml` with `fastapi` | Pydantic models |
| Flask | `requirements.txt` / `pyproject.toml` with `flask` | Marshmallow schemas |
| Django / DRF | `manage.py` | DRF serializers |
| Gin | `go.mod` with `gin-gonic/gin` | `binding:"required"` tags |
| Fiber | `go.mod` with `gofiber/fiber` | go-playground `validate:"…"` tags |
| Rust (Actix / Rocket) | `Cargo.toml` with `actix-web` or `rocket` | `#[validate(…)]`, `Option<T>` as optional |
| Spring Boot | `pom.xml` / `build.gradle` with Spring Boot | `jakarta.validation` |
| Ktor | `build.gradle` with `io.ktor` | — |
| ASP.NET Core | `*.csproj` with `Microsoft.AspNetCore.App` | Data Annotations |
| Rails | `Gemfile` with `rails` | `resources` expanded into its API actions |
| Phoenix | `mix.exs` with `phoenix` | the router's `scope` and `resources` |
| OpenAPI / Swagger | `openapi.yaml`, `openapi.json`, `swagger.*` | the spec itself |

The real list is printed by `apisrc --help`, which reads it from the
scanner registry. This table adds where each piece comes from.

When detection cannot get it right — a monorepo with the manifest at the
root, an aliased dependency, a manifest that is generated during the
build — you can say so: `--framework <id>`.

If your project already publishes an `openapi.yaml`, that scanner covers
any framework even when it is not on the list.

---

## Getting started

```bash
# 1. Install (it ships in the GitHub releases, not on npm)
bun add -g github:CartagoGit/api-source-tanit

# 2. Generate, from the root of your project
apisrc generate

# 3. Import into Postman the .json from tanit/
```

Full guides: **[installation](docs/INSTALL.md)** ·
**[per framework](docs/FRAMEWORKS.md)** ·
**[importing into Postman](docs/POSTMAN.md)**

---

## What it generates

Against `examples/example-express`:

```
tanit/
├── example-express.postman_collection.json     ← the collection
├── example-express.local.postman_environment.json
├── example-express.dev.postman_environment.json
├── example-express.staging.postman_environment.json
└── example-express.produccion.postman_environment.json
```

The collection ships with:

- **The endpoints grouped in folders** by resource, with authentication
  first.
- **Example bodies** derived from your real validation rules, with the
  type and format of every field.
- **Path params as variables** (`{{id}}`), with an example value.
- **Bearer auth** at collection level, already wired.
- **A login that stores the token only** — see below.
- **A stable id**: regenerating and importing again **updates** the
  collection in Postman, it does not create a copy.

## Authentication without copying tokens

If your API exposes a login endpoint, the collection ships with the flow
already assembled:

1. You fill in `authUsername` and `authPassword` in the environment. Once.
2. You run **Login**.
3. The token is stored on its own in `token` and every other endpoint uses it.

The token goes into the environment, so it **survives closing Postman**. If
you have a refresh endpoint, that is captured too; if you have a logout,
it is cleared.

There is nothing to configure: the script probes the usual response paths
at runtime (`access_token`, `token`, `data.access_token`,
`accessToken`, `jwt`…). If your API returns it in an unusual place, it is
declared with `tokenResponsePath` in the config.

---

## Commands

```bash
apisrc generate    # generates the collection + environments
apisrc ui          # opens a web interface to use it without a terminal
apisrc list        # lists the detected endpoints
apisrc stats       # how many endpoints per method and zone
apisrc check       # is the collection still in sync?
apisrc validate    # validates the JSON against schema v2.1.0
apisrc push        # uploads the collection to your Postman workspace
apisrc watch       # regenerates on the fly while you edit routes
```

Those eight, and only those eight, are what the binary dispatches.

Main flags:

| Flag | What it is for |
|---|---|
| `--project-root <path>` | Root of the project to scan |
| `--basename <name>` | Base name of the output files |
| `--output <path>` | Full path of the `.json` |
| `--envs <a,b,c>` | Which environments to generate |
| `--inspect` | Reports only; writes nothing |

All of them are in [docs/INSTALL.md](docs/INSTALL.md#flags-and-environment-variables).

---

## Without a terminal: the interface

```bash
apisrc ui
```

It brings up a web interface on `http://127.0.0.1:4771` — or the next free
port — and opens the browser. It listens **on this machine only**: it is
not reachable from the network.

And it only answers its own page. Listening on `127.0.0.1` is not enough:
the server is not reachable from outside, but it is reachable from the
browser of whoever runs it, so any web page you visit while it runs could
make requests to it. Every start generates a witness token that goes
inside the served HTML; a page from another origin cannot read it.

From there you pick the project folder, inspect it before writing
anything, and generate in whichever formats you want. It calls the same
pipeline as the CLI: it is not a second implementation that drifts apart.

The CLI binaries can serve the Angular app in the browser with
`apisrc ui`. They are built into `dist/`.

```bash
bun run build:binary:linux
bun run build:binary:windows
bun run ui:binary:linux
```

To open the native window from Windows or WSL, run
`bun run ui:binary:windows`. The command uses `dist/desktop/windows/Tanit.exe`
and its sidecar `apisrc.exe`. If the pair does not exist yet, Windows can
build it with the Tauri toolchain. From WSL, the command opens the
already-built portable pair.

To edit the Angular interface, run `bun run ui:dev`. The development
server opens the app through the Application API and refreshes the tab
when you save. `bun run build:web` prepares the files for Apache in
`dist/web/browser/`. [Web deployment](docs/UI.md#serving-the-build-with-apache).

And to use it without installing any of Node there are native installers
that open that same interface in their own window:

```bash
bun run desktop:build:linux    # .deb + .AppImage
bun run desktop:build:mac      # .dmg + .app
bun run desktop:build:windows  # .msi + .exe
```

Each platform only builds its own — every installer requires the SDK of
its system; the three of them come out of CI.

- How to install them: [docs/DESKTOP-INSTALL.md](docs/DESKTOP-INSTALL.md)
- How to publish them: [docs/DESKTOP-PUBLISH.md](docs/DESKTOP-PUBLISH.md)

---

## Configuration (optional)

It works without configuring anything. Keep your configuration in
`examples/<project>/config.constant.ts` inside the project so that Tanit
detects it. In the CLI you can point at a different location with
`--config` when generating or uploading a collection. You can customize the
name, the base URL per environment and the folder grouping. See the
[configuration example](examples/example-app/config.constant.ts).

The automatic collection identity is based on the real project folder and
the selected service. Repeating the analysis in the same location keeps
the ID even when the display name changes. If you move the project, clone
it into another folder or switch between native Windows and WSL paths, the
automatic identity may change.

To keep a collection that is already imported into Postman, copy its
`info._postman_id` into the `collectionId` field of the configuration
before generating or uploading again. Use that same value if you want to
share the identity across locations or systems.

---

## Development

To run the Angular toolchain and the repository packaging tools with
Node, use Node 22.12 or a later LTS release. The development patches of
`pacote` and `node-gyp` adapt their calls to the `tar` 8 streams API,
which requires Node 22.

```bash
bun install
bun run validate     # the gate: typecheck + lint + tests + real generation
```

`bun run validate` is the only thing you have to run. It chains:

| Step | What it checks |
|---|---|
| `typecheck` | `tsc --noEmit` |
| `lint:tools` | the plugin's MCP tools do not read `process.env` |
| `test` | the full suite |
| `validate:examples` | really generates the 25 projects in `examples/` and validates each collection |

And separately, before publishing:

```bash
bun run validate:package   # packages, installs in a clean project and runs the binary
```

Contributing: [CONTRIBUTING.md](CONTRIBUTING.md).
State and decisions: [canonical audits](docs/delendai/proposals/INDEX.md) and
[proposals](docs/delendai/proposals/).

---

## License

MIT.
