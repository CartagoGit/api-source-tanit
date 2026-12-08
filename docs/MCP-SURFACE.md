# What an MCP tool is and what it is not, in this project

> Decision from `x00001` S4. It lives in `docs/` and not in `proposals/`
> because **it is not a proposal**: there is nothing to execute, it is the
> criterion the decision is made with. `lint:proposals` said it before I
> did — it requires `<kind><NNNNN>-<slug>.md` for everything that lives
> there.

The MCP surface grew by intuition: four tools at first, then six, then
ten. Each one was added because "it was needed", and that works until
somebody asks why `watch` is missing and `stats` is not.

This document fixes the criterion so that the answer does not depend on
who is looking.

## The criterion

A command deserves to be a tool when it meets **all three**:

1. **Its result is data, not a screen.** An agent has to be able to act
   on what it returns without reading it as prose.
2. **It ends.** It starts, does something and returns. A process that
   stays alive does not fit in a request-response cycle.
3. **Its effects are declarable.** You can say up front whether it reads,
   writes, goes to the network or spawns processes, and the host decides
   with that whether to ask for confirmation.

## The ten that qualify

| Tool | Effects | Where it writes | Why |
|---|---|---|---|
| `generate` | `write` | `server` | It is the product. It returns paths, counts and warnings. |
| `init` | `write` | `server` | It writes a **valid** configuration without the agent having to invent the shape of `ProjectConfig`. |
| `push` | `network`, `write` | `remote` | It publishes to Postman. It returns what was created or updated, with its UID. |
| `scan` | — | — | What the discovery sees, before generating anything. The answer to "why does it not find my routes?". |
| `summary` | — | — | The project already interpreted, without writing. |
| `check` | — | — | Has the collection drifted out of sync with the code? With both drift lists. |
| `list` | — | — | The endpoints of the collection, as data. |
| `stats` | — | — | The size and the shape, to size it up without reading the JSON. |
| `validate` | — | — | Whether the collection satisfies the Postman schema. |
| `test` | `spawn` | — | It runs the suite and returns the steps with their result. |

The **Where it writes** column is not decoration: it is the `writeRoot`
the host reads on boot. A tool that declares `write` and does not say
where it writes **makes the MCP server fail to boot** — the editor shows
"the server stopped while handling this request" and the reason is buried
in the server's stderr. `bun run lint:mcp-surface` checks it before it
gets that far.

`generate` and `init` write into the project they document: the server's
own root, unless the caller names another one. `push` writes nothing
here: the collection lands in the Postman workspace. The detail and the
why of each one live in
[`docs/delendai/AGENT-BOOTSTRAP.md`](delendai/AGENT-BOOTSTRAP.md#321-effects-and-write-root--the-registration-contract).

## The ones that do not, and why

### `watch` — it does not end

It stays alive watching the tree. A tool that never returns does not fit
request-response: the host would keep waiting, and the agent has no way
to receive "a file changed" three minutes later.

It has already bitten from the other side too: launched from `/tmp` it
walked the directory, found a stray project among the temporaries and
generated its collection. That, fired by an agent over a badly resolved
root, is a process watching somebody's disk without anybody having asked
for it.

**Alternative for an agent:** call `check` whenever it wants to know
whether there is drift. It is the same question, answered when it is
asked.

### `open` — its result is a window

It opens Postman in the browser. It returns no data: the result is an
application appearing on somebody's screen. An agent that called it
could not check whether it worked, and whoever is in front would receive a
window they did not ask for.

**Alternative:** `generate` already returns `collectionPath`. Showing the
path is information; opening a window is an interruption.

### The interactive assistant — it asks

It lives in `packages/ui/interactive.script.ts` and works through
chained questions. An MCP tool has nobody to talk to.

**Alternative:** the tools that already exist. The assistant is a wrapper
around them for whoever is in a terminal.

### The web interface (`ui`) — it brings up a server

Same case as `watch`: it opens a port and stays. And on top of that with
a page that expects a browser in front of it.

## What to do when adding a command

Run it through the three conditions. If it meets them, it gets a tool and
the `lint:mcp-surface` gate requires it to declare `inputSchema` and
`outputSchema`. If it does not meet them, **this document gains a row**
explaining which one fails and what is offered instead.

What does not work is leaving it undecided: a command with no tool and no
explanation is indistinguishable from an oversight, and that is exactly
what was happening with `check`, which had been in the CLI from the start
with nobody knowing why it was not exposed.

## `agent-orchestrator` (c00004)

This project declares the `agent-orchestrator` plugin with a minimal set
of options so that `delendai_agent-orchestrator_dispatch` can run over
`FakeDispatchPort` (idempotent for tests/fixtures). The section is there
so the team knows **what** is being injected and **why** the fallback is
fine while no real port exists.

> **c00004 (chore)**: with `allowFakeDispatchPort: true` in
> `delendai.config.json#plugins["agent-orchestrator"].options`, the
> dispatch runs with the `FakeDispatchPort` (idempotent for
> tests/fixtures). Until `@delendai/core` publishes a real
> `BoundedAgentPort`, this is the supported fallback.

The final shape of the port descriptor lives in `portFactory.kind` and
stays declared even though it is ignored today: when the sibling repo
`delendai` publishes `BoundedAgentPort`, the host will resolve the
descriptor by `kind: "in-process-subagent"` and this config change will
be enough — without having to touch `delendai.config.json` again.
