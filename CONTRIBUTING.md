# Contributing to `api-source-tanit`

> **Source of truth**: this file + [`docs/delendai/AGENT-BOOTSTRAP.md`](docs/delendai/AGENT-BOOTSTRAP.md)
> + [`docs/NAMING.md`](docs/NAMING.md). Humans and LLMs committing to
> this repo are expected to follow this contract without exception.
>
> It used to point at `docs/extension-contract.md`, which stopped
> existing when the extension contract was retired (`p00006`). A source
> of truth that does not exist is worse than none: it sends people
> looking instead of telling them the rule.

---

## Commit style — Conventional Commits

Every commit message in this repo uses **Conventional Commits**,
lowercase, scoped, with a short imperative subject and a wrapped body.

### Prefix → kind

| Prefix | When to use |
| --- | --- |
| `feat:` | New user-facing capability (new tool, new CLI flag, new endpoint). |
| `fix:` | Bug fix that affects existing behaviour. |
| `refactor:` | Internal change with no user-facing behaviour delta. |
| `perf:` | Internal change that improves performance. |
| `test:` | Test-only change (new specs, vitest harness, fixture data). |
| `docs:` | Documentation-only change (README, bootstrap, agents, proposals). |
| `chore:` | Build / CI / deps / repo plumbing with no user-facing impact. |
| `style:` | Whitespace / formatting-only (no logic change). |
| `build:` | Build system / dep tree / packaging. |
| `ci:` | CI workflow change. |

### Subject rules

- Lowercase (`feat:`, never `Feat:` or `FEAT:`).
- Imperative mood (`add`, never `added` or `adds`).
- ≤ 72 characters after the prefix.
- No trailing period.
- Optional scope: `feat(plugin):`, `fix(parser):`, `docs(readme):`.

### Body rules

- Wrap at **72 columns**.
- Explain **why**, not what.
- Reference the proposal id (`p00001` / `p00004`) when the change
  closes a slice.
- Reference a host commit when the change unblocks a delendai
  upstream change.

### Good examples

```
feat: orchestrator agent routes requests to 4 bounded subagents

Implements p00005 S0 + p00012. The new agent at
.github/agents/api-source-tanit-orchestrator.agent.md never
invokes postman_exporter_* tools directly — that lane belongs
to the bounded subagents. It owns the state machine and the
memory_save + proposals_close_slice close-out.
```

```
fix(agents): replace unsupported MCP glob with explicit tool names

VS Code silently ignores 'mcp-project-delendai/*' in the agents'
`tools:` permission list — confirmed by the prompt validator warning
"Unknown tool 'mcp-project-delendai/*' will be ignored." Each
agent was left with only `read, search` (or `read, search, execute`),
unable to invoke the MCP server at all.

Replace the glob with the **concrete tool names** the agent actually
needs …
```

### Bad examples

```
[FEAT] Plugin delendai api-source-tanit + config local   ← wrong prefix style
Fix bug in parser                                          ← no prefix
feat: stuff.                                               ← trailing period
feat: add a new feature that does something useful          ← too vague
```

---

## Containers — for what your machine cannot do

The everyday loop is still `bun run` in your terminal; it takes seconds.
[`.docker/`](.docker/README.md) is for the rest:

| Shortcut | What it does |
| --- | --- |
| `bun run docker:validate` | The gate in a clean environment |
| `bun run docker:binaries` | The four self-contained executables |
| `bun run docker:installers` | The `.deb`, built and checked |
| `bun run docker:smoke` | The binary in an image with **no Bun and no Node** |
| `bun run docker:shell` | A shell inside, for when something breaks |

They exist because `f00001` needed Rust to package the desktop UI and
the dev machine had none. The alternative was committing a Tauri
scaffold without compiling it once — and this repo already learned what
that costs: `list`, `init` and `enrich` were all broken because nobody
had ever run them.

The first container run paid for itself: it found four failures that
were invisible on a machine that happened to have the right things
lying around. They are listed in [`.docker/README.md`](.docker/README.md).

## File conventions

This repo follows the same TypeScript profile as `@delendai/core`.
Full table in [`docs/NAMING.md`](docs/NAMING.md#sufijos-por-carpeta),
which is derived from what `lint:naming` actually enforces. The
executive summary:

| Suffix | Folder | What it is |
| --- | --- | --- |
| `*.interface.ts` / `*.constant.ts` | `packages/contracts/` | Shared types and frozen constants. |
| `*.helper.ts` | `packages/core/helpers/` | Pure utilities, no I/O. |
| `*.service.ts` | `packages/core/` | Stateful business logic. |
| `*.pipeline.ts` / `*.orchestrator.ts` / `*.adapter.ts` | `packages/core/` | Module kinds with their own meaning — see NAMING.md. |
| `*.exporter.ts` | `packages/core/exporters/` | One `IExportTarget` per output format. |
| `*.scanner.ts` | `packages/frameworks/` | One framework's route discovery. |
| `*.script.ts` | `packages/cli/commands/`, `scripts/` | One CLI command, or one repo gate. |
| `*.tool.ts` | `integrations/delendai/src/lib/tools/` | One MCP tool per file. |
| `*.agent.md` | `.github/agents/` | One Copilot subagent per file. |

The old table named `contracts/`, `services/` and `helpers/` as
top-level folders. They have lived under `packages/` for three
reorganisations.
| `*.script.ts` | `scripts/` | Entrypoints invocables por `bun run`. |
| `*.scanner.ts` | `frameworks/` | Un framework por fichero. |
| `*.registry.ts` | `frameworks/` | El catálogo de lo concreto. |
| `*.pipeline.ts` / `*.orchestrator.ts` / `*.adapter.ts` | `services/` | Tipos de módulo con significado propio; no son un servicio cualquiera. |
| `*.spec.ts` / `*.test.ts` | `tests/<sección>/` | Unitario / de integración. |

`bun run lint:naming` lo comprueba. Sin él la convención existía en este
documento y en ningún sitio más: había un `lint-tool-no-process.ts` que
era un script sin decirlo y un `sections.ts` que no lo era y vivía entre
ellos.

### Carpetas contenedoras, en plural

`contracts/`, `helpers/`, `services/`, `frameworks/`, `scripts/`,
`tests/`, `examples/`, `plugins/`.

Una carpeta contiene **varias** cosas de ese tipo. `helper/` con 8
helpers dentro no describe nada. Antes había ocho carpetas y dos
convenciones, solo por historia.

### El árbol

```
packages/
  core/            lo agnóstico — no nombra ni un framework
    contracts/     interfaces y constantes compartidas
    domain/        collection-builder, auth-flow, param-inferrer…
    discovery/     pipeline, orchestrator, resolución de proyecto
    adapters/      del contrato de scanner a EndpointSpec
    helpers/       funciones puras
  frameworks/      lo concreto — 12 scanners, parsers y el registro
  cli/             dispatcher + un fichero por comando en commands/
  ui/              asistente interactivo
  plugin/          plugin de delendai, paquete independiente
scripts/
  gates/           typecheck, los 4 lints, validate, changed
  build/           binario compilado
tests/             espejo de packages/
examples/          un proyecto por framework
```

### Las capas y su dirección

```
packages/contracts/     interfaces, tipos y constantes. Sin implementación
        ↑
packages/core/          núcleo agnóstico
        ↑
packages/frameworks/    los 21 scanners y sus parsers
        ↑
packages/cli/ + ui/     raíz de composición: une las dos
```

La flecha va en un solo sentido y `bun run lint:boundaries` lo exige.
El núcleo importando de `frameworks/` es lo único que separa "somos
agnósticos" de "decimos que somos agnósticos", y se rompió tres veces
antes de que hubiera un lint mirándolo.

### Los tipos y las constantes viven en `packages/contracts/`

Ni una `export interface`, `export type` o constante exportada fuera de
ahí. `bun run lint:contracts` lo exige.

No es preferencia de estilo. Con el tipo pegado a la función que lo
estrenó, **usar el tipo arrastra la implementación**: la interfaz web
importaba `IProjectSummary` de `core/discovery/summary.service`, así que
para tipar un resumen se llevaba el pipeline entero; el plugin MCP
importaba el catálogo de nombres de `frameworks/index` —con los 21
scanners detrás— para declarar un `z.enum` de 21 strings.

Y lo peor no es el peso: nada impide que se dupliquen.
`SummaryOutputSchema` reescribía `IProjectSummary` con zod, las dos se
separaron, y el esquema declaraba 6 campos mientras el handler devolvía
18.

Dos cosas **no** son contrato aunque usen `const`: un asset que el
programa sirve tal cual (`UI_HTML`) y una raíz de composición de objetos
ya instanciados (`DEFAULT_REGISTRY`). Están declaradas en las
`EXCEPTIONS` del gate con su motivo escrito, y el gate también falla
cuando una excepción deja de hacer falta.

Los detalles, en [`packages/contracts/README.md`](packages/contracts/README.md).

### Regex `g`: nunca se mueve el `lastIndex` de uno compartido

Un regex con `g` guarda su posición en `lastIndex`. Si vive a nivel de
módulo, esa posición **la comparte todo el fichero**, y moverla desde
una función altera el bucle de quien llamó.

`lint:regex-state` lo prohíbe (salvo `= 0`, que es saneamiento seguro).
La alternativa es una línea:

```ts
const propio = new RegExp(COMPARTIDO.source, COMPARTIDO.flags);
```

Costó una sesión de WSL: en el scanner de Fiber, un helper devolvía el
`lastIndex` al inicio del match actual y el bucle exterior encontraba la
misma ruta para siempre.

### Rutas: nunca se cuentan `..`

`scripts/helpers/root.helper.ts` tiene un nombre para cada carpeta y
cada fichero conocido del repo. `lint:paths` prohíbe
`resolve(__dirname, "../../..")` fuera de los tres ficheros que
implementan la alternativa.

El motivo es que contar niveles **falla en silencio**: al mover el
fichero la constante apunta a otro sitio y no lanza nada, simplemente no
encuentra. Mordió cuatro veces durante la reorganización, y una de ellas
dejó al lint de propuestas diciendo "no se encontró ninguna propuesta"
como si el repo estuviera vacío.

| Quién | Qué usa |
| --- | --- |
| Gates y tests del repo | `scripts/helpers/root.helper.ts` |
| Código de producción | `findRepoRoot()` de `packages/core/helpers/` |
| Tests del plugin | `workspaceRoot()` de su `tests/helpers/` |

`root.helper.spec.ts` comprueba que **todo** lo declarado existe en
disco, así que mover una carpeta sin actualizar el registro rompe el
gate nombrando la constante exacta.

### Servidores MCP: se declaran una vez

`.mcp.json` en la raíz es la **fuente de verdad**. `.vscode/mcp.json` se
deriva de él con `bun run mcp:sync` y `lint:mcp` falla si han derivado.

**No lo edites a mano**: se regenera desde `.mcp.json`, y el aviso no
está dentro del fichero precisamente porque no puede estar.

No es un capricho: Claude Code lee `{ "mcpServers": … }` con rutas
relativas y VS Code lee `{ "servers": … }` con `${workspaceFolder}`. El
contenido difiere, no solo el nombre del fichero, así que un enlace
simbólico no vale. Manteniéndolos a mano, cambias uno y el otro se queda
viejo hasta que un servidor no arranca y nadie sabe por qué.

Y `.vscode/mcp.json` se genera como **JSON estricto, sin comentarios**.
VS Code admitiría comentarios (JSONC), pero ese fichero no lo lee sólo
VS Code: el runtime de DelendAI lo parsea al arrancar con `JSON.parse`,
y un `//` delante hace que el servidor salga con código 1 y vuelva a
intentarlo, en bucle. JSON estricto es un subconjunto de JSONC: un
fichero sin comentarios lo lee todo el mundo. `lint:mcp` vigila que los
dos ficheros parseen en estricto.

### El nombre del servidor: `DelendAI:api-source-tanit`

El servidor se registra con la clave **`DelendAI:api-source-tanit`**, y esa
clave no es decorativa: es la que **cualifica los nombres de las tools**. Un
`.agent.md` que concede `tools: [read, delendai:api-source-tanit/*]` pide las
tools del servidor registrado con ese nombre.

La clave **no se elige**: el runtime la deriva del nombre publicado del
paquete (`package.json#name`) con la convención `DelendAI:{proyecto}`, y la
reescribe —junto con los grants— en cada arranque si no coincide. Por eso
el nombre del paquete y el nombre del servidor no pueden separarse: cambiar
el uno sin el otro deja el registro fuera de lo que el runtime espera.

Por eso los grants y la clave no pueden separarse: si renuevas la
clave y no los grants, el agente sigue arrancando y lo único que pasa
es que **se queda sin tools MCP**, sin que nada lo diga. El gate
[`lint:mcp-server-key`](scripts/gates/lint-mcp-server-key.script.ts)
comprueba que todo grant nombra un servidor registrado en `.mcp.json`,
y que los dos ficheros de configuración declaran los mismos.

La identidad de proyecto sigue la convención `DelendAI:{proyecto}`.
`DelendAI:api-source-tanit` identifica el registro del cliente; el servidor
mantiene su namespace MCP y sus nombres de herramientas. Los grants incluyen
la referencia normalizada del host: `delendai:api-source-tanit/*`. El gate
reconoce los dos puntos y comprueba también los grants a otros proyectos.

El comando `delendai` debe estar instalado en el PATH del host. Se usa
`mcp --workspace=. --config=./delendai.config.json`, sin fijar una
rama del host ni una ruta a un checkout vecino. La configuración de
VS Code fija su cwd y expande las rutas desde `${workspaceFolder}`.

### Dónde escribe la herramienta

En `<proyecto escaneado>/tanit/`. **Nunca** en `build/`: es
la carpeta de salida por defecto de Gradle, de muchos proyectos de Go y
de medio mundo de Makefiles, y su `clean` la borra entera. La constante
es `OUTPUT_DIR_NAME` en `contracts/postman.constant.ts`.

### Hard rules

- **Dot, never hyphen.** `foo.service.ts`, not `foo-service.ts`.
- **One tool per file.** No multi-tool `tools.ts`.
- **One agent per file.** No multi-agent `agents.ts`.
- **El plugin nunca importa `packages/core/` a pelo.** The plugin only invokes
  `scripts/cli.script.ts` via `bun run` from a workspace context.
- **Services never import `plugins/`.** Services stay runtime-safe.
- **`services/` never imports `frameworks/`.** Lo exige
  `lint:boundaries`.

---

## MCP tool reference format (agents)

VS Code's prompt validator accepts the slash form
`<server-name>/<tool-or-glob>` in the agent `tools:` permission list.
The legacy form (`delendai_overview`) is renamed on save with a
yellow squiggle. Use the slash form.

There is **one MCP server** in this workspace (`delendai`, registered
in `.vscode/mcp.json`). The plugin tools (`postman_exporter_generate`,
…) live **inside** that server under the namespace prefix. So every
MCP tool reference uses the `delendai/...` prefix; the plugin tools
are reachable as `delendai/postman_exporter_generate`, etc. The
`postman_exporter/*` form is **not** a valid MCP server here.

Pick the narrowest pattern that covers the lane — **least privilege**:

| Pattern | When |
| --- | --- |
| `delendai/<server>_<plugin>_<tool>` (slash-qualified) | **Always preferred.** The `<server>` prefix is the namespace, the second `<server>_<plugin>_<tool>` is the actual tool ID. e.g. `delendai/delendai_proposals_proposal_board`, `delendai/postman_exporter_generate`. |
| `delendai/*` | Avoid. Grants ~190 tools. Use only if the agent legitimately needs every one. |

The double `<server>` prefix (`delendai/delendai_*`) is intentional:
the **slash-form** names the MCP server (the first `delendai`); the
**tool ID** keeps the original `<server>_<plugin>_<tool>` triple that
the server itself emits (e.g. `delendai_proposals_proposal_board`).
The prompt validator renames `delendai_proposals_proposal_board`
→ `delendai/delendai_proposals_proposal_board` on save; if you
forget the slash you'll see the same yellow squiggle.

---

## TypeScript + lint gates

**El único comando que hay que pasar es `bun run validate`.** Encadena,
en este orden:

| Paso | Comando | Qué caza |
| --- | --- | --- |
| Typecheck | `bun run typecheck` | Tipos, imports que faltan, contrato del plugin mal. |
| Lint de tools | `bun run lint:tools` | `process.cwd()` / `process.env.X` / rutas absolutas en `integrations/delendai/src/lib/tools/`. |
| Lint de propuestas | `bun run lint:proposals` | Carpeta que no coincide con el `status`, ids repetidos, nombres de fichero que no empiezan por su id. |
| Tests | `bun test` | La suite completa. |
| Generación real | `bun run validate:examples` | Genera los 25 proyectos de `examples/` y valida cada colección: schema v2.1.0, sin requests duplicadas, sin `{{variables}}` sin declarar, `_postman_id` presente. |

Se ejecuta en CI (`.github/workflows/validate.yml`) con el mismo comando,
así que lo que pasa en local pasa en CI.

`bun run check` es otra cosa: verifica una colección **ya generada**
contra las rutas del código. Necesita un `bun run build` antes y un
proyecto host. No forma parte del gate.

---

## Agent tool matrix (canonical)

The 5 agents in `.github/agents/` each declare **only the tools they
need** in the `tools:` permission list. The list is exhaustive — the
agent does **not** pick up additional permissions at runtime.

Los permisos efectivos viven en los cinco archivos de `.github/agents/`:
orchestrator, proposal_guardian, implementation_runner, delivery_verifier y
technical_investigator. Todos conceden acceso al servidor del proyecto con
`delendai:api-source-tanit/*`; las herramientas disponibles se consultan en el
catálogo vivo del servidor. No se mantiene aquí una segunda lista de tools.

---

## Cómo aterriza el trabajo — el grafo tiene que contar la historia

El trabajo **nunca** se commitea directamente en `develop`: sale de una
rama `wip/<agente>/<kind>/<propuesta>-<slice>-g<generación>/<tema>`,
se publica como pull request y se integra con **merge commit**, no
con squash.

| | |
|---|---|
| `delendai.config.json` → `development.integration.mergeMethod` | `merge` |
| `delendai.config.json` → `development.integration.linearHistory` | `false` |
| `delendai.config.json` → `development.integration.deleteMergedWorkRef` | `true` |
| `delendai.config.json` → `development.integration.requireLatestIntegration` | `true` |
| `delendai.config.json` → `development.integration.releaseRequiredApprovals` | `1` |
| GitHub → `develop` → *Require linear history* | **desactivado** |
| GitHub → repositorio → *Allow merge commits* | **activado** |
| GitHub → repositorio → *Automatically delete head branches* | **activado** |

**Las tres cifras que deciden qué pasa al integrar.** Una entrega se
valida contra la integración actual (`requireLatestIntegration: true`):
con cuatro agentes trabajando a la vez, una entrega validada contra una
base vieja no dice si el resultado sigue siendo cierto. Una release la
aprueba alguien que no la escribió (`releaseRequiredApprovals: 1`): la
que la escribió ya sabe que funciona. Y la rama de la publicación se
borra al integrar (`deleteMergedWorkRef: true`), porque en este repo una
unidad publica **una propuesta entera con sus slices** — lo que queda
es exactamente lo que hay que borrar.

El gate `lint:integration-policy` comprueba que estas tres cifras son
las que dice el repositorio y las que declara la configuración: un
documento y una configuración son dos verdades, y la segunda gana sin
que nadie lo note si nadie las compara.

**Por qué merge commit y no squash.** Un squash **destruye** los
commits de la rama: entran cuatro commits y aterrizan como uno, y
cuando la rama se borra ya no queda registro de qué entró ni cuándo.
El merge commit conserva el trabajo en su **propia línea de
desarrollo** y nombra la rama que lo produjo, así que la ascendencia
sobrevive a la rama. `git log --first-parent develop` sigue dando **una
línea por cambio**, que es justo la lectura que se buscaba con el
squash — el merge commit es estrictamente más información por el mismo
precio.

**El interruptor que faltaba: el del repositorio, no el de la rama.**
*Require linear history* es la mitad de la rama; la otra mitad es el
propio repositorio: **`allow_merge_commit`**. Son cosas distintas, y
por eso una rama puede aceptar merge commits perfectamente mientras el
repositorio se niega a producirlos. En ese estado el trabajo
**aterriza aplastado**: `gh pr merge --merge` falla con *"Merge
commits are not allowed on this repository"*, y el squash —el único
método que quedaba— aplana la historia igual que siempre.

Eso fue exactamente lo que pasó: la política decía `merge` y el
repositorio decía `squash`. Dos respuestas a la misma pregunta, y
ganaba la que borra las ramas del grafo. Por eso los dos lados se
aplican y se verifican desde la **misma** política:

| Quién | Qué hace |
|---|---|
| `.github/workflows/protect-develop.yml` → *Apply the repository merge strategy* | `PATCH /repos/<repo>` con los tres interruptores derivados de `mergeMethod` |
| `.github/workflows/protect-develop.yml` → *Verify the merge strategy is in place* | Comprueba que lo aplicado coincide con lo declarado |
| `scripts/gates/branch-protection.script.ts` | En cada CI: si `mergeMethod` es `merge` y el repositorio no permite merge commits, el gate **falla** |

**Por qué GitHub exige dos métodos.** GitHub no admite dejar un solo
método de merge habilitado (*"you need to allow either squash or rebase
merge strategies, or both"*). Con `mergeMethod: "merge"` quedan
habilitados **merge y squash**; la política sigue decidiendo cuál usa
la integración.

**Por qué GitHub no debe volver a activar *Require linear history*.**
Un historial lineal **prohíbe** el propio merge commit que lleva la
ascendencia: sin él, `git log --graph` vuelve a mostrar una sola línea
y las ramas desaparecen de la historia. Es el interruptor que
contradice a `mergeMethod: "merge"`.

**Por qué aquí la rama sí se borra.** En este repo una unidad publica
**un pull request por propuesta**, con todas sus slices: los pull
requests mergeados lo enseñan —`pr/…-all-g1/…` en el nombre—. Borrar la
rama al integrar, entonces, no deja ninguna slice sin publicar. Y no se
pierde nada: la integración es un **merge commit**, así que los commits
de la rama siguen en la historia de `develop` y `git log --graph
develop` los enseña aunque la rama ya no exista.

Por eso `development.integration.deleteMergedWorkRef` está en `true`: con
esa política, el repositorio borra la rama de la publicación al integrar
—el interruptor *Automatically delete head branches* de GitHub, activado
aquí— y el runtime borra la ref de trabajo local cuando su contenido ya
está en `develop`.

**El borrado automático puede fallar, y entonces nadie se entera.** Una
rama abandonada, un worktree que se quedó, una publicación que alguien
empujó a mano: nada de eso avisa. `bun run lint:work-refs` lo vigila en
cada `lint`, y `delendai work doctor` lo dice cuando se le pregunta.

Cómo leerlo:

```bash
git log --graph --oneline develop      # las ramas se ven
git log --first-parent --oneline develop   # una línea por cambio
```

---

## Los restos — ramas, worktrees y refs que ya no guardan nada

Una unidad de trabajo publica su trabajo en una rama (`pr/...`) y trabaja
en otra (`wip/...`). Cuando ese trabajo aterriza en `develop`, las dos
refs dejan de guardar nada… y se quedan. El clon se llena de ramas que
nadie sabe si son trabajo vivo o trabajo ya integrado.

El runtime sabe lo que es un resto y sabe limpiarlo (`delendai work
reap`, `delendai work retire`, `delendai work doctor`). El gate
`lint:work-refs` **le pregunta**: con el runtime instalado, usa el
informe del doctor (`delendai --json work doctor`), y sus veredictos y su
remedio son los del runtime, palabra por palabra. Sin runtime —la CI de
este repo no lo instala, porque el runtime vive en otro repositorio— el
gate hace la misma pregunta con `git`: si el commit de la ref es
ancestro del de la rama de integración. Los dos modos hablan de lo
mismo con los mismos nombres, así que el veredicto es el mismo; sólo
cambia quién lo pronuncia.

| veredicto | qué es un resto | cómo se quita |
|---|---|---|
| `publications-hold-work` | una publicación (`pr/…`) cuyo trabajo ya está integrado | `delendai work retire --ref=refs/heads/pr/… --reason="landed on develop"` |
| `no-abandoned-work-refs` | una ref de trabajo (`wip/…`) local sin worktree encima | `delendai work publish`, o `delendai work retire --ref=refs/heads/wip/… --reason="<por qué>"` |
| `no-leftover-worktrees` | un worktree que no está en ninguna ref de trabajo | `git worktree remove --force <ruta>` |
| `no-husk-directories` | un directorio junto a las unidades que no es una unidad | `delendai work reap --apply` |

Lo que el gate **no** toca, porque no es un resto:

- Las refs de trabajo **del forge** (`wip/…` en `origin`): el runtime
  las deja a propósito, como archivo del trabajo ya integrado.
- Los claims del runtime (`refs/delendai/claims/…`).
- Las refs retiradas (`refs/retired/…`): guardan el commit de un
  trabajo retirado para que no se pierda, y no son ramas.

---

## Proposal workflow

Every non-trivial change starts as a proposal under
`docs/delendai/proposals/`. **The folder IS the state** — same layout
as the `delendai` repo:

| Folder | `status:` |
|---|---|
| `ready/` | `ready` |
| `in-progress/` | `in-progress` |
| `review/` | `review` |
| `done/<kind>s/` | `done` |
| `paused/` | `paused` |
| `blocked/` | `blocked` |
| `retired/` | `retired` |
| `legacy/` | `legacy` |

Moving the file and changing `status:` is a **single** operation;
`bun run lint:proposals` fails if you only do one of the two. Always
reference a proposal by its `id`, never by its filename — filenames move,
ids do not. Full rules in
[`docs/delendai/proposals/README.md`](docs/delendai/proposals/README.md).

```yaml
---
id: p<NNNN>
title: "<short title>"
kind: feat | fix | refactor | perf | test | docs | chore
status: ready | in-progress | review | done | paused | blocked | retired | legacy
type: proposal
track: api-source-tanit
date: <YYYY-MM-DD>
related:
    - <sha or proposal id>
---
```

The 12 proposals already in `ready/` are the implementation roadmap.
Each proposal owns its slices; each slice has its own gate. The
orchestrator agent (`orchestrator`) drives the
state machine.

### `sync_proposals` se invoca después de cualquier transición de propuestas

El orquestador Delendai ofrece una herramienta
`delendai_proposals_sync_proposals` que reescribe los nombres de
archivo de las propuestas al arquetipo
`<kind><NNNNN>-<slug>.md` y las mueve a la carpeta que coincide
con su `status:`. Tanit la usa de forma rutinaria como parte del
flujo de cierre de propuestas:

- Tras `proposal_transition { to: "done" | "in-progress" | "review" }`,
  invoca `sync_proposals` para que el archivo quede en su carpeta
  semántica (`done/<kind>/`, `in-progress/<kind>/`, etc.) con el
  nombre canónico.
- El filename builder arreglado en `@delendai/core` (helper
  `stripIdPrefixFromTitle`) ya no duplica el id cuando el `title:`
  empieza por `xNNNNN …`.

La fuente de verdad local de las propuestas es:

1. El filesystem: el `status:` del frontmatter y la carpeta
   deben coincidir.
2. [`docs/delendai/proposals/INDEX.md`](docs/delendai/proposals/INDEX.md):
   regenerado a mano con `bun run lint:proposals:gen-index` (alias
   `bun run lint:proposals:fix`). Cualquier propuesta que falte
   del INDEX o apunte a un path que no existe es drift detectable
   por `bun run lint:proposals` (regla x00032 S1).

Si un agente (humano o IA) crea o renombra una propuesta, el flujo
esperado es:

1. `create_proposal` (crea con frontmatter canónico) o `edit` del
   archivo a mano.
2. `sync_proposals` (reubica y normaliza el filename).
3. `bun run lint:proposals:gen-index` (regenera INDEX).
4. `git add docs/delendai/proposals/` + commit.

---

## What is NOT negotiable

- Clean code, SOLID principles, no duplication.
- One file per tool, one file per agent, one file per slice helper.
- `process.cwd()` / `process.env.X` / absolute paths in tools.
- A Conventional Commit subject (the body can be free-form).
- A test or a slice note for every non-trivial change.

Everything else (naming, structure, ordering) is open for discussion
in the proposal that wants to change it.
