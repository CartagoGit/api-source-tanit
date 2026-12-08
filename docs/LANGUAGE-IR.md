# The agnostic LanguageIR — how a language is mounted on top

Tanit analyses source code and finds APIs. Today it does it with
**26 scanners**, and each scanner knows how the language it reads is
written. This document explains the contract that was put **underneath**
that layer so that the next language does not force a rewrite of the
pipeline.

- The contract: [`packages/contracts/interfaces/language-ir/`](../packages/contracts/interfaces/language-ir/)
- The reference implementation (TypeScript):
  [`packages/core/language-frontends/typescript/typescript-frontend.helper.ts`](../packages/core/language-frontends/typescript/typescript-frontend.helper.ts)
- The tests that watch it:
  [`tests/contracts/language-ir-shape.spec.ts`](../tests/contracts/language-ir-shape.spec.ts) and
  [`tests/core/typescript-frontend-shape.spec.ts`](../tests/core/typescript-frontend-shape.spec.ts)

---

## 1. The problem it solves

An Express scanner looks for `app.get("/users", handler)`. A Fastify one
looks for `@app.get("/users")`. A Gin one looks for `r.GET("/users", h)`. A
Spring one looks for `@GetMapping("/users")`. Four scanners, four
grammars, and **four copies** of the same question: what route does this
file declare?

While there was only one language, that duplication was tolerable. As
soon as the second, the third and the fourth came in, each scanner had to
reimplement — and maintain — the "read the file" part of its language. A
change in how a NestJS decorator is read forces you to look at five
scanners.

The contract below separates the two halves:

- **Reading the file** — that is what a *language frontend* takes care
  of.
- **Understanding what was read** — that is what the *agnostic IR* takes
  care of, and it is the same for every language.

---

## 2. The contract

Five interfaces, in `packages/contracts/interfaces/language-ir/`:

| Interface | What it answers |
|---|---|
| `ILocation` | where is this? (file, line, column) |
| `ISymbol` | what does this file declare? (functions, classes, methods, variables) |
| `ICallExpression` | what calls what? (receiver, method, arguments) |
| `IDecorator` / `IAttribute` | which markers hang off each declaration? |
| `ILanguageFrontend` | how is a file of this language read? |

None of them mentions a concrete language. That is not a stylistic
aspiration: there is a test that checks it. The test
[`tests/contracts/language-ir-shape.spec.ts`](../tests/contracts/language-ir-shape.spec.ts)
strips the comments from the contracts and looks in what is left for
`ts`, `babel`, `TSFile`, `TSSymbol`, `estree`… If somebody writes a
contract that depends on the TypeScript implementation, the test fails.

### The two design decisions that matter

**The call is described with structure, not with text.** `ICallExpression`
separates the receiver (`receiver`), the way of reaching it
(`receiverKind`) and the method (`method`). The `callee` — `"this.router.get"`,
`"server[\"get\"]"` — is kept for the error messages, but not for
deducing the verb: a consumer that splits the text on dots loses
`this.router.get` (the verb would be `router`) and `server["get"]`
(there is no dot). The six forms the IR recognizes:

| `receiverKind` | Example |
|---|---|
| `identifier` | `app.get(...)` |
| `this` | `this.router.get(...)` |
| `member` | `api.router.get(...)` |
| `factory` | `getRouter().get(...)` |
| `computed` | `server["get"]` |
| `optional` | `router?.get(...)` |

The `computed` case is written without parentheses on purpose: the member
is accessed with a computed expression (`server["get"]`), not with a name.

### The position: the anchor, not the node

`ILocation` asks for file, line and column. The column is not "where the
node starts": it is where the **anchor** is — the thing that identifies
what is being looked for.

| What | Where the anchor is | Example |
|---|---|---|
| A declaration | the **name** it introduces | `class A {` → the `A`, column 6 |
| A marker | the **name** it carries | `@Get()` → the `Get`, column 1 |
| A call | the **expression** that is called | `app.get(...)` → the `app` |

The difference matters. A decorated class **starts** at its decorator
(`@Controller`), so the node is on line 1; but its name is on line 2. A
consumer that positions by column has to receive a *coherent* pair — the
line and the column have to talk about the same thing — and that pair is
the one of the name.

The TypeScript frontend complies with this: the normalized AST only
carried the **line** of each declaration (the scanners never needed the
column), so the columns are read from the **same syntax tree** that
produced the AST. One parse, two views.

**The visibility of a method comes from its class.** The TypeScript
frontend does not model member visibility, so a method inherits the one
of the class that contains it: the public method of an exported class
**is** visible from outside the module, and the one of a class that is
not exported is not. It is a declared approximation, not an accident —
and there is a test that pins it.

**The decorator and the attribute are the same thing.** In JavaScript and
in Python it is called a *decorator*; in Java, an *annotation*; in C#, an
*attribute*. The mechanism is identical — a name, some arguments and the
declaration it hooks onto — so the contract declares it once (`IAttribute`)
and publishes `IDecorator` as an alias. A Java frontend and a Python one
fill the same slot, and the consumer decides by the **name** of the marker
(`"Get"`, `"GetMapping"`, `"HttpGet"`), which is data and not vocabulary.

---

## 3. The reference implementation

The TypeScript frontend already existed: `typescript.parser.ts` produces
a `TSFile` (imports, symbols, classes, calls, decorators) that the
JavaScript scanners consume. It has **not been replaced** — a view has
been added next to it.

```
packages/core/language-frontends/typescript/
  typescript.parser.ts          # the usual parser (no changes)
  typescript-frontend.helper.ts # the agnostic view (new)
  index.ts                      # the barrel (one new export)
```

The new file does **one single parse** and projects the result:

- The symbols come from `TSFile.symbols` and `TSFile.classes`.
- The decorators come from `TSFile.decorators`.
- The calls come from the LanguageIR (`buildLanguageIRFromProgram`), which
  is the one that recognizes the six forms of callee.

The contract asks for a position; the LanguageIR stores it as a character
range and the frontend converts it to line and column. The
**declarations** do not come with a range: the normalized AST only
brings the line, and the column is read from the syntax tree — the same
one everything else comes from (see "The position: the anchor, not the
node", above).

What has **not** changed: `parse()`, `parseModule()`,
`parseModuleWithProgram()` and `extractRoutes()` return exactly what
they returned. The JavaScript scanners have not been touched. That is
what makes the refactor invisible to the current consumers, and there is
a test that checks it
([`tests/core/typescript-frontend-shape.spec.ts`](../tests/core/typescript-frontend-shape.spec.ts)).

### 3.1 When the parse fails: degrade, do not throw

The reference frontend calls `parseWithProgram`, which **throws** a
`SyntaxError` when the file does not compile. For direct use — a test, a
script — that is fine: the caller can catch the error. For a production
frontend, no: a scanner cannot abort the whole scan because one file has
odd syntax.

The path the scanners use today is `parseModuleWithProgram`
([`packages/core/language-frontends/typescript/typescript.parser.ts`](../packages/core/language-frontends/typescript/typescript.parser.ts)),
which **degrades**: it returns `null` and records the reason in
`diagnostics`.

```ts
const diagnostics: Array<IParseDiagnostic> = [];
const parsed = parseModuleWithProgram(raw, filename, diagnostics);
if (!parsed) {
  // The file could not be read. We move on to the next one and the
  // reason stays visible for whoever wants to report it.
  return { routes: [], diagnostics };
}
const { tsFile, program } = parsed;
```

The rule is a single one: **a production frontend never throws because of
a file it cannot parse**. It degrades — empty document and diagnostic —
and lets the scan continue.

`parseWithProgram` and `parse` are the back door: they serve direct use,
when the caller knows how to handle the error. The degrading variant is
the one used in production, and it is the one the next language's
frontend has to use.

---

## 4. A minimal, reference frontend

This is the skeleton of a frontend. It is **complete**: it can be copied,
given a different `languageId` and compiled.

```ts
// packages/core/language-frontends/<language>/<language>-frontend.helper.ts
import type {
  ICallExpression,
  IDecorator,
  ILanguageDocument,
  ILanguageFrontend,
  ISymbol,
} from "../../../contracts/interfaces/language-ir/language-ir.interface.js";

/**
 * The frontend for one language: it reads a file and answers the four
 * questions of the agnostic contract.
 */
export const exampleFrontend: ILanguageFrontend = {
  languageId: "example",

  parse(source: string, filename: string): ILanguageDocument {
    // 1. Read the file with whatever parser this language has.
    //    If the read FAILS, degrade: do not throw. Record the reason
    //    in a diagnostic and return an empty document, so that the
    //    scan which called us continues with the next file.
    // 2. Project what was read onto the agnostic shapes.
    const symbols: ISymbol[] = [];
    const calls: ICallExpression[] = [];
    const decorators: IDecorator[] = [];

    return { languageId: "example", filename, symbols, calls, decorators };
  },

  extractSymbols(document: ILanguageDocument): ReadonlyArray<ISymbol> {
    return document.symbols;
  },

  extractCalls(document: ILanguageDocument): ReadonlyArray<ICallExpression> {
    return document.calls;
  },

  extractDecorators(document: ILanguageDocument): ReadonlyArray<IDecorator> {
    return document.decorators;
  },
};
```

> **A production frontend degrades, it does not throw.** If the parse
> fails, it returns an empty document and leaves the reason in the
> diagnostic; the scan continues. Section 3.1 explains it with the path
> the scanners use today.

And the barrel of the folder:

```ts
// packages/core/language-frontends/<language>/index.ts
export { exampleFrontend } from "./<language>-frontend.helper.js";
```

> **The suffix of the file.** The naming rule (`lint:naming`) accepts
> `.parser.ts` and `.helper.ts` inside
> `packages/core/language-frontends/typescript/` (the folder of the
> reference frontend has its own rule). For a **new** language, the rule
> of the parent folder accepts `.parser.ts` — so the frontend file is
> called `<language>-frontend.parser.ts`. A `.service.ts` — which is what
> the original proposal proposed for the TypeScript frontend — does not
> pass the gate, and this slice does not touch the gate.

---

## 5. Mounting a real language

### 5.1 The skeleton

Every new language is a folder inside
`packages/core/language-frontends/`, with **exactly the same shape** as
the TypeScript one:

```
packages/core/language-frontends/python/
  python-frontend.helper.ts   # implements ILanguageFrontend
  index.ts                    # barrel
```

That is all. `packages/core/discovery/`, `packages/core/language-ir/`
and the exporters are not touched.

### 5.2 With tree-sitter

The four languages that have a tree-sitter grammar available — Python,
PHP, Go and Java — share the same skeleton: `tree-sitter` parses into a
concrete syntax tree, and the frontend walks that tree with queries and
projects what it finds.

```ts
import { Parser, type Node } from "tree-sitter";
import Python from "tree-sitter-python";

const parser = new Parser();
parser.setLanguage(Python);
```

The frontend is three steps, and only the first one is specific to the
language:

1. **Parse.** `parser.parse(source)` → the tree. It is the only thing
   that knows what a `decorated_definition` or a `method_declaration` is.
2. **Walk the tree.** One query for each thing the contract asks for:
   declarations, calls and markers.
3. **Project.** Each node of the tree becomes an `ISymbol`, an
   `ICallExpression` or an `IDecorator`.

```ts
// 3. Project — the part that does NOT change from one language to another.
function toSymbol(node: Node, filename: string): ISymbol {
  return {
    name: node.childForFieldName("name")?.text ?? "",
    kind: "function",
    exported: !isPrivate(node),
    location: { file: filename, line: node.startPosition.row + 1, column: node.startPosition.column },
  };
}
```

### 5.3 What changes in each language

| Language | Grammar | Where the route lives | Markers |
|---|---|---|---|
| Python | `tree-sitter-python` | `call` over `decorator` | decorator (`@app.get`) |
| PHP | `tree-sitter-php` | `member_call_expression` | attribute (`#[Route]`) |
| Go | `tree-sitter-go` | `call_expression` with `selector` | — (there are no markers) |
| Java | `tree-sitter-java` | `method_invocation` | annotation (`@GetMapping`) |

Three of the four have markers and one does not. The contract solves it
without per-language branches: a frontend without markers returns
`decorators: []` and the rest of the chain does not find out. A Java
frontend fills the same slot as a Python one, because `IDecorator` and
`IAttribute` are the same shape.

Go is the interesting case: it has no decorators, and its way of
declaring a route (`r.GET("/x", h)`) is already a call with a receiver.
The Go frontend does not need anything the others do not have.

### 5.4 And the scanner

The scanner of a new language is a **new** scanner, in
`packages/frameworks/scanners/`, and it consumes the contract:

```ts
import { pythonFrontend } from "../../core/language-frontends/python/index.js";

export class PythonProjectScanner implements IProjectScanner {
  scan(file: string, raw: string): ParsedRoute[] {
    const document = pythonFrontend.parse(raw, file);
    return document.calls
      .filter((call) => call.method === "get")
      .map((call) => ({ method: "GET", path: String(call.args[0]?.value ?? "") }));
  }
}
```

That scanner **does not know** there is a tree-sitter tree behind. If
tomorrow the Python frontend changes parser, the scanner is not touched.

> **Where the scanners live today.** The original proposal named
> `packages/core/scanners/`. That folder **does not exist** in this
> repository: the scanners are in
> `packages/frameworks/scanners/`. The agnostic contract does not change
> where they live, and no existing scanner is modified when a new
> frontend is added.

---

## 6. What must not be touched

When adding a language, **nothing** of this is modified:

- `packages/core/discovery/` — the pipeline that finds files and hands
  out work between scanners.
- `packages/core/language-ir/` — the LanguageIR the JavaScript scanners
  already consume.
- `packages/contracts/interfaces/core/language-ir.interface.ts` — the
  IR that already exists, with its consumers.
- The scanners that are already there — Express, NestJS, Fastify, Hono,
  Next.js, tRPC and the rest.
- The exporters.

The new contract is **additive**: a folder of contracts and a folder of
frontends. The consumers of the current IR keep talking to the current
IR.

---

## 7. How it is checked

```bash
bun run typecheck
bun run lint:contracts
bun run test:core
bun run validate
```

The two tests that watch the contract:

- `tests/contracts/language-ir-shape.spec.ts` — that the contracts do not
  name any concrete language, that the five interfaces are there, that
  the TypeScript IR complies with them and that a frontend of a language
  that does not exist yet (written inside the test itself) fits in the
  same contract. Besides that:
  - the contract **cannot import outside its folder** (a rule that does
    not depend on the vocabulary: an
    `import … from "../core/language-ir.interface.js"` used to slip in
    without any of the other rules seeing it), and no reachable **type
    chain** — following the imports from within — names a language
    (`TS*`, `Babel*`);
  - **every registered frontend** — each folder of
    `packages/core/language-frontends/*/` — implements the whole
    contract, so the language that arrives tomorrow cannot break the
    shape without a test saying so.
- `tests/core/typescript-frontend-shape.spec.ts` — that the TypeScript
  frontend complies with the contract at runtime, that the six forms of
  callee survive structured, that the refactor is invisible and that no
  scanner mentions a concrete parser.

### The allowlist of the IR that is still TypeScript

The gate that watches "no consumer of the IR uses concrete
implementations" looks at the **code** of `packages/frameworks/scanners/`,
`packages/frameworks/laravel/`, `packages/core/language-ir/` and
`packages/core/discovery/` — the prose may name the parser behind it; the
code may not.

Two paths stay **outside** that criterion, and the list is explicit:

| Path | Why |
|---|---|
| `packages/core/language-ir/` | The TypeScript IR that already existed, consumed by the six JavaScript scanners. |
| `packages/core/discovery/host-config-parser.service.ts` | The parser of the host configuration, which reads TypeScript. |

Migrating them to the agnostic contract is an **explicit no-goal** of
the slice that introduced the contract: the work is planned for a later
proposal. Until then, the dependency is an **allowlist entry with its
reason**, not a hole nobody looks at — and a test checks that the
entries exist and that there is only one.
