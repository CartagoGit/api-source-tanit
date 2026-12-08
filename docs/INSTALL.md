# Installation and usage

> **How it is distributed.** Tanit is not published on npm. It is
> distributed in the **GitHub release**, as a self-contained executable
> per platform: you download it and it works, with neither Bun nor Node
> on the target machine. See [Install from the release](#install-from-the-release).
>
> Meanwhile, it can also be installed **from the repository** — see
> [Install from the repository](#install-from-the-repository).
>
> That the package works when installed is verified automatically:
> `bun run validate:package` packages it with `npm pack`, installs it in
> a clean project and runs the binary against a real API.

Three ways to use it, depending on how you work.

- [From the release](#install-from-the-release) — the self-contained executable.
- [From the repository](#install-from-the-repository) — while there is no release.
- [Global](#1-global) — you install it once and use it in any project.
- [Per project](#2-per-project) — it is pinned in the repo and the whole team uses it.
- [Without installing](#3-without-installing-bunx) — a one-off run.

Common requirement: **[Bun](https://bun.sh) 1.0 or later**, unless you
use the self-contained executable, which does not need it.

## Local MCP host during development

The `@delendai/cli` package is not published yet. In this repository, the
development MCP host runs from the local sibling checkout through the
configuration that already exists in `.mcp.json`; VS Code uses its
synced copy in `.vscode/mcp.json`.

That local boot is intentional while the package is not available on
npm. Once it is published, it can be replaced by the
`bunx --package @delendai/cli mcpv mcp` form described in the bootstrap.

---

## Install from the release

Every GitHub release carries the self-contained executable per platform.
It needs neither Bun nor Node installed.

| Platform | File |
|---|---|
| macOS (x64 / arm64) | `apisrc-darwin-x64` / `apisrc-darwin-arm64` |
| Linux (x64) | `apisrc-linux-x64` |
| Windows (x64) | `apisrc-windows-x64.exe` |

```bash
# macOS
curl -fsSL -o apisrc \
  https://github.com/CartagoGit/api-source-tanit/releases/latest/download/apisrc-darwin-arm64
chmod +x apisrc
./apisrc --version
```

On Windows, `apisrc-windows-x64.exe` is downloaded and run the same way.

---

## Install from the repository

```bash
# Global
bun add -g github:CartagoGit/api-source-tanit

# Or as a development dependency of your project
bun add -d github:CartagoGit/api-source-tanit
```

Cloning and packaging also works:

```bash
git clone https://github.com/CartagoGit/api-source-tanit
cd api-source-tanit && bun install
npm pack                       # produces api-source-tanit-0.1.0-alpha.1.tgz

cd ~/projects/my-api
bun add -d /path/to/api-source-tanit-0.1.0-alpha.1.tgz
```

In both cases the `apisrc` binary is available.

```bash
curl -fsSL https://bun.sh/install | bash   # if you do not have it
bun --version
```

---

## 1. Global

The comfortable option if you touch several projects.

```bash
bun add -g github:CartagoGit/api-source-tanit
```

From the root of your API:

```bash
cd ~/projects/my-api
apisrc generate
```

Output:

```
→ Orchestrator: framework=express
  · 9 routes in code, 9 specs (with validation: 9, without: 0).
→ Auth: login in "Create Login" stores the token automatically, refresh wired up.

✔ Collection written to ~/projects/my-api/tanit/my-api.postman_collection.json
  · 9 requests in 3 folders (14.3 KB).
  · Environment "Local" → …/my-api.local.postman_environment.json (5 vars)
```

Next step: **[import into Postman](POSTMAN.md)**.

---

## 2. Per project

This way the whole team uses the same version and nothing has to be
installed by hand.

### Projects with `package.json` (Node, NestJS, Next.js, Express…)

```bash
bun add -d github:CartagoGit/api-source-tanit
```

```jsonc
// package.json
{
  "scripts": {
    "postman": "apisrc generate"
  }
}
```

<!-- lint:docs ignore — `postman` is a script of the project of whoever
     uses the tool, not of this repo. -->

```bash
bun run postman
```

### Projects without `package.json` (PHP, Python, Go, Java, .NET)

There is no need to put a `package.json` in your repo. It is invoked with
the self-contained executable and `--project-root`:

```bash
apisrc generate --project-root .
```

And it is written down wherever you already keep your tasks:

```makefile
# Makefile
.PHONY: postman
postman:
	apisrc generate --project-root .
```

```yaml
# composer.json (Laravel/Symfony) — scripts section
"scripts": {
    "postman": "apisrc generate --project-root ."
}
```

```toml
# pyproject.toml with taskipy
[tool.taskipy.tasks]
postman = "apisrc generate --project-root ."
```

> **`--project-root` is not optional here.** Without it, the CLI scans
> the directory of the package itself and generates an empty collection.
> If you see `0 final requests`, this is it.

---

## 3. Without installing (`bunx`)

To try it before deciding:

```bash
bunx api-source-tanit generate --project-root .
```

---

## 4. Binary, without installing any runtime

If your team has people without Bun or Node — the normal thing in PHP,
Python, Go, Java or .NET projects — there is a self-contained executable
per platform. It needs nothing else.

```bash
# Linux x64
curl -L https://github.com/CartagoGit/api-source-tanit/releases/latest/download/apisrc-linux-x64 \
  -o /usr/local/bin/apisrc
chmod +x /usr/local/bin/apisrc

apisrc generate --project-root .
```

Available: `linux-x64`, `linux-arm64`, `darwin-x64`, `darwin-arm64` and
`windows-x64.exe`.

From the checkout you can build and try each platform with Bun:

| Task | Command |
| --- | --- |
| Build the Linux x64 CLI | `bun run build:binary:linux` |
| Build the Windows x64 CLI | `bun run build:binary:windows` |
| Build and start Angular with the Linux binary | `bun run ui:binary:linux` |
| Build and start Angular with the native Windows binary | `bun run ui:binary:windows` |
| Build Angular separately | `bun run build:app` |

The built binaries go into the repository's `dist/`, also from WSL. You
can pick another destination with `--out <folder>`. Use a Windows path in
PowerShell or its mount path from WSL. `bin/` holds the launchers for the
source code. Git ignores the binaries in `dist/`.

The `ui:binary:*` commands prepare Angular in its output folder and
show the local URL. You can pass `--port 4780` and stop the interface
with `Ctrl+C`.

`bun run build:binary` builds for the current platform. The command
`bun run build:binary --all` generates the five targets. The `.exe`
carries the Tanit icon and the desktop packages use the format of their
platform.

It weighs between 60 and 95 MB because it includes the runtime. In
exchange, whoever uses it installs nothing.

---

## Where the output is written

In order of priority:

1. `--output <path.json>` — exact path of the file.
2. `--output-dir <folder>` — destination folder.
3. `TANIT_OUTPUT_DIR` — same idea, through an environment variable.
4. By default: **`<project root>/tanit/`**.

The names come from the name of the project, or from `--basename`:

```
<basename>.postman_collection.json
<basename>.<environment>.postman_environment.json
```

It is a good idea to add `tanit/` to the `.gitignore` of your project,
unless you want to version the collection to review it in the PRs.

---

## Commands

| Command | What it does |
|---|---|
| `generate` | Generates the collection and the environments. It is the one you will use. |
| `list` | Lists the detected endpoints, grouped by zone. |
| `stats` | Counts endpoints by method and by zone. |
| `check` | Compares the already generated collection with the routes in the code and reports desyncs. It requires having run `generate` before. |
| `validate` | Validates the generated JSON against the Postman schema v2.1.0. |
| `watch` | Regenerates on save. It stays watching the project until you stop it with Ctrl+C. |
| `push` | Uploads the collection **directly** to your Postman workspace, without going through the file. |
| `ui` | Opens the graphical interface in the browser. For whoever does not want to learn the flags. |
| `history` | Lists the previous generations stored in `~/.tanit/history.jsonl` with `--limit N`, a filter by `--project`, `--json` output and `--clear`. |
| `sync` | Reuses the generation pipeline to synchronize the state; with `--dry-run` it inspects without writing files. |
| `serve` | Starts the local host to serve the interface and its application operations. |
| `scan` | Scans the project and, with `--shadow`, optionally persists a state snapshot without changing the reading authority. |

### `history` — see what was generated before

```sh
apisrc history --limit 20
apisrc history --project <path> --json
apisrc history --clear
```

To synchronize using the same generation pipeline:

```sh
apisrc sync --project-root .
apisrc sync --project-root . --dry-run
```

To inspect routes and write the durable state in shadow mode:

```sh
apisrc scan --project-root . --shadow
```

To start the local host of the interface and its operations:

```sh
apisrc serve --project-root .
```

```sh
apisrc ui
```

It brings up the interface on `localhost`, opens the browser and that is
it. You pick the folder of your API, **you see what was detected before
anything is written** and you choose which formats you want.

```
✔ Interface at http://127.0.0.1:4771
  · Listening on this machine only: not reachable from the network.
  · Ctrl-C to stop.
```

Two things worth knowing:

- **It only listens on your machine.** This reads the source code on
  your disk; being reachable from the office network would not be a
  convenience.
- **If the port is taken, it looks for another one.** You do not need to
  know what a port is to use it. With `--port <n>` you choose it
  yourself, and with `--no-open` it does not open the browser and only
  prints the URL.

It adds no dependency: the server is the one Bun already carries
inside, and the interface travels embedded in the executable itself.


### `watch` — while you develop

```sh
apisrc watch --project-root .
```

It generates once and stays watching. Every time you save a routes
file, it generates again and says what changed:

```
[19:50:58] ✔ 9 requests in 3 folders · express · 54 ms
[19:51:12] · changed src/routes/orders.ts
[19:51:12] ✔ 11 (+2) requests in 3 folders · 61 ms
```

The `+2` is what turns the trace into information: without it you have to
remember how many there were before.

It accepts `--format` and `--framework` just like `generate`. And
`--once` generates once and exits, which is what a pipeline needs —
checking that the collection still comes out, without a process that
never ends.

### `push` — without going through the file

```sh
export TANIT_API_KEY=pmak-...      # created at postman.co/settings/me/api-keys
apisrc push --project-root .
```

It scans, builds the collection and uploads it. If one already exists
with the same `_postman_id`, it **updates** it instead of creating
another one next to it.

| Flag | What it controls |
|---|---|
| `--api-key <key>` | The key. Better through `TANIT_API_KEY`: a flag stays in the shell history. |
| `--workspace <id>` | Which workspace. By default, the personal one. |
| `--no-environments` | Uploads only the collection. |
| `--framework <id>` | Same as in `generate`. |

Before generating anything, to see what it would detect:

```bash
apisrc generate --project-root . --inspect
```

---

## Flags and environment variables

| Flag | Variable | Default | What it controls |
|---|---|---|---|
| `--project-root <path>` | `TANIT_PROJECT_ROOT` | it is searched by walking up from the cwd | Which project is scanned |
| `--output-dir <path>` | `TANIT_OUTPUT_DIR` | `<project>/tanit/` | Output folder |
| `--framework <id>` | — | (auto-detection) | Forces the framework when detection cannot get it right |
| `--allow-empty` | — | — | Does not fail when no endpoint is found |
| `--output <file>` | — | — | Exact path of the `.json` |
| `--basename <name>` | `TANIT_OUTPUT_BASENAME` | name of the project | Base name of the files |
| `--config <path>` | `TANIT_CONFIG` | auto-detected | The `.tanitrc.json` or `config.constant.ts` to use |
| `--envs <a,b,c>` | — | Local, Dev, Staging, Production | Which environments to generate |
| `--format <a,b,c>` | — | `postman` | Output formats (see below) |
| `--inspect` | — | — | Reports only; does not write |
| `--open` | — | — | Opens Postman when it finishes |

The flags win over the environment variables.

---

## Other formats

Postman is the default format, but not the only one. `--format` accepts
several separated by commas:

```sh
apisrc generate --format postman,openapi
```

| Format | Comes out as | What it is for |
|---|---|---|
| `postman` | `.postman_collection.json` | The usual one. It goes alone if you do not ask for anything else. |
| `openapi` | `.openapi.yaml` | OpenAPI 3.1.0. SDKs, gateway configuration and documentation come out of it. |
| `insomnia` | `.insomnia.json` | Insomnia v4. The ids are stable, so reimporting **updates** instead of duplicating. |
| `bruno` | a **folder** `.bruno/` | One `.bru` per request. It is plain text designed so that a Git diff reads well. |
| `har` | `.har` | HAR 1.2, for the browser DevTools and the replay tools. |
| `curl` | `.curl.sh` | One `curl` per endpoint, with the variables taken from the environment. |

A format that does not exist fails **before** scanning and lists the
valid ones. And if the format cannot represent something, it says so: a
GraphQL project exported to OpenAPI warns about which operations are
lost, because OpenAPI identifies an operation by route and method and
GraphQL has a single endpoint.

`apisrc --help` lists the formats by reading them from the registry, so
that list never goes stale.

---

## Optional configuration

It works without configuration. When you want fine-grained control, create
a `config.constant.ts` at the root of your project:

```ts
// config.constant.ts — the root of your API
import type { ProjectConfig } from "api-source-tanit";

export const config: ProjectConfig = {
  // ...
};
```

The most useful things you can put in it:

```ts
export const config: ProjectConfig = {
  name: "my-api",
  collectionName: "My API",
  collectionDescription: "Endpoints of the production API",
  baseUrl: "http://localhost:8000/api",

  // Pin it if you move or rename the project and want to keep the
  // collection you already have imported into Postman.
  collectionId: "…",

  // Only if your API returns the token in an unusual place. By default
  // access_token, token, accessToken, data.access_token, data.token,
  // data.accessToken, jwt and id_token are tried.
  tokenResponsePath: "result.credentials.jwt",

  environments: [
    { name: "Local", overrides: { baseUrl: "http://localhost:8000/api" } },
    { name: "Production", overrides: { baseUrl: "https://api.mycompany.com" } },
  ],
};
```

The complete commented file is in
[`examples/example-app/config.constant.ts`](../examples/example-app/config.constant.ts).

---

## Common problems

### `0 final requests`

The scan did not find the project. Check, in the routes block the command
prints, that `projectRoot` points where you think:

```bash
apisrc generate --project-root /absolute/path/to/your/api
```

If `projectRoot` is right, look in [FRAMEWORKS.md](FRAMEWORKS.md) which
files the scanner of your framework expects to find.

### `Could not determine the project root`

Pass `--project-root <path>` or define `TANIT_PROJECT_ROOT`.

### Endpoints are missing

Every scanner documents its limitations in
[FRAMEWORKS.md](FRAMEWORKS.md). Dynamically built routes (in a loop, or
with the path in a variable) are not detected: the analysis is static.
For those cases they are declared by hand in an
`endpoints.constant.ts`, which is merged with what was auto-detected.

### `command not found: apisrc`

The global Bun installation is not in the `PATH`:

```bash
export PATH="$HOME/.bun/bin:$PATH"   # add it to your .bashrc or .zshrc
```

## From another ecosystem (without installing bun or node)

`bin/` has thin launchers. They do not reimplement anything: they resolve
where the engine is — a cached binary, a global installation, `bunx`,
`npx`, or downloading it from the release — and pass it the arguments.

| Ecosystem | Command |
| --- | --- |
| Shell (Linux, macOS) | `./bin/apisrc generate --project-root .` |
| Windows (PowerShell) | `.\bin\apisrc.ps1 generate --project-root .` |
| Python | `python bin/wrappers/apisrc.py generate --project-root .` |
| PHP / Composer | `php bin/wrappers/Apisrc.php generate --project-root .` |

The downloaded binary is cached in `~/.tanit/`. It is changed with
`TANIT_HOME`.

### In your build file

```jsonc
// package.json
"scripts": { "postman": "apisrc generate --project-root ." }
```

```jsonc
// composer.json
"scripts": { "postman": "php bin/wrappers/Apisrc.php generate --project-root ." }
```

```makefile
# Makefile
postman:
	./bin/apisrc generate --project-root .
```

```go
// Go
//go:generate ../bin/apisrc generate --project-root .
```

```groovy
// build.gradle
task postman(type: Exec) { commandLine './bin/apisrc', 'generate', '--project-root', '.' }
```

**Why they are so thin.** The previous version of this reimplemented the
generator in Node, Python and PHP. The three copies drifted from the
original, none of them had tests, and when the project became agnostic
the three were still Laravel-only without anybody noticing. They were
retired in p00021. There is **one** engine, and a test checks that no
launcher mentions anything about the domain.

## When detection does not get it right

Auto-detection goes through manifests (`composer.json`, `go.mod`,
`Cargo.toml`, `package.json`…). There are project shapes where it
**cannot** work:

- A monorepo whose manifest is at the root and the API in a
  subdirectory.
- An aliased dependency, or a fork with another package name.
- A manifest that is generated during the build and is not in the
  repository.

In those cases, say so:

```sh
apisrc generate --project-root ./services/api --framework fastify
```

An id that does not exist fails right away and lists the valid ones. The
ids are the ones in the table of `docs/FRAMEWORKS.md`.
