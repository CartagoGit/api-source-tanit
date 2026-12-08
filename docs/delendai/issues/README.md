# Scaffolded issues

Here the delendai `issues` plugin writes when it is asked to prepare an
issue for GitHub.

## Why it is not inside `proposals/`

Because it was, and it was a mistake with consequences. `scaffoldDir`
pointed at `docs/delendai/proposals/retired/issues`, that is **inside the
proposal tree**, where `lint:proposals` demands that every file be named
`<kind><NNNNN>-<slug>.md`. The first issue the plugin had written there
would have broken the repository gate without anybody understanding
why.

Conceptually it does not fit either: a scaffolded issue is not a retired
proposal. They are two different things with two different lifecycles.

`tests/cli/mcp-config.spec.ts` now checks that **all** the directories
the configuration declares exist, not only the `roots`. That was the
hole through which this happened.
