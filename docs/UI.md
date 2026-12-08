# The interface (`apisrc ui`)

The tool without a terminal. You point it at the folder of your API, you
see what is detected before anything is written, and you generate the
collection. Everything the screen offers is here.

If you have not installed the tool yet: [INSTALL.md](INSTALL.md).

---

The distributed binaries include Angular and serve it with `apisrc ui`.
It is the same app the desktop uses. To work on the frontend from the
repository, use `bun run ui:dev`. The checkout also keeps a fallback
built-in interface if there is no Angular build yet.

---

## The desktop app

The app is a **real** client of the Application API: what you see on
screen is what the backend answers, not a mock. To see it in the
browser, against the real backend:

```bash
bun run ui:dev                # Angular and Application API with development reload
bun run build:app             # compiles the frontend that Tauri uses
bun run ui:web                # serves that build and the API on the same origin
```

### Analyzing API consumption

Open **API consumption**, choose the frontend folder and, if you want to
compare routes, choose a backend too. The report shows the observed
calls, their location in the code and the cases Tanit could not resolve.
With a backend selected, it shows the matches, the calls with no
operation and the ones with several candidates.

In **Several projects**, look for the frontend folders and the backend
services you want to use. Select the candidates and add each link
explicitly. If the same route fits several selected services, the
report keeps the candidates visible and marks the call as ambiguous.

On the desktop you can use the system picker. In the browser, use the
URL of `apisrc ui` and choose a path the Tanit process can read. A
static website cannot read the folders of your machine.

### Serving the build with Apache

Build the web app and start the Application API in another terminal.

```bash
bun run build:web
bun run ui:web --port 5200 --proxy-origin http://127.0.0.1:8080 --no-open
```

Use `dist/web/browser/` as the document root. The build includes
`.htaccess`, which brings the app back when a route like `/endpoints` is
reloaded and keeps the responses of the resources and of the API.

Configure Apache 2.4 with `mod_rewrite`, `mod_proxy` and `mod_proxy_http`.
Adjust the path to the build and use the port the Application API
printed.

```apache
Listen 127.0.0.1:8080
<VirtualHost 127.0.0.1:8080>
    ServerName 127.0.0.1
    DocumentRoot "/absolute/path/dist/web/browser"
    DirectoryIndex index.html
    ProxyPreserveHost On
    ProxyPassMatch "^(/api(?:/.*)?)$" "http://127.0.0.1:5200$1"

    <Directory "/absolute/path/dist/web/browser">
        Options FollowSymLinks
        AllowOverride FileInfo
        Require local
    </Directory>
    <Location "/api">
        Require local
    </Location>
</VirtualHost>
```

Open `http://127.0.0.1:8080`. The proxy preserves that origin and the
browser authenticates its requests with a per-run token. The backend
operates on the projects accessible to the user who runs it. The active
selection is recovered when the same tab is reloaded.

What is in the sidebar, in **four groups**. The groups say what the app
is for what you are doing; the sections are what is inside.

### Inspect — what is in the project

| Section | What it does |
|---|---|
| **Overview** | The recognized frameworks, the endpoints and the services of the open project. |
| **Endpoints** | The real list, with the filters in the backend: service, transport, authentication, validation, framework, responses, confidence and source file. Choosing one asks for its detail: transport, detected auth, validation rules, response statuses and file and line. |
| **Services** | The detected services and their transports. |

### Produce — what comes out of the project

| Section | What it does |
|---|---|
| **Export** | The export center: Preview with the files that would be written, their size and whether any of them would overwrite what is already there; and **Generate**, which really writes them, in the same folder the preview looked at. |
| **Stats** | How many requests there are, by method and by zone. |
| **Check** | Compares the collection with the code: it says which routes are missing and which requests are not in the code. |
| **Validate** | The invariants of a Postman v2.1.0 collection, with the errors separated from the warnings. |
| **Sync** | Generates and writes, or only shows what it would write. |
| **Push** | Uploads the collection to Postman. The key comes from the app's store and **does not come back**: the response says what happened, not what was used. |

### Observe — what is happening

| Section | What it does |
|---|---|
| **Live** | The subscription to source changes. |
| **History** | The session events —the snapshot taken and the files that changed underneath— and the **revisions** of the project: every export leaves one on disk, and two of them can be compared. |
| **Diagnostics** | What the scan noticed about the project: the warnings of the generation and the detectors that could not read a file. |

### The history that outlives the session

Every export leaves a **revision** on disk
(`~/.tanit/history/<project>/`, one file per revision), with its hash
and with the configuration it was made with. The folder can be moved
with `TANIT_HISTORY_DIR`.

That allows three things that were not possible before:

- **Compare** two revisions: which operations appeared, which
  disappeared, which changed and how each one was configured.
- **Export again** an earlier revision, exactly as it was.
- **Restore** a revision: its collection goes back to the project.

A revision outlives the session that created it, and also the app: it
is a file, not an in-memory state.

The CLI does **not** leave revisions. Its `history` is the log of runs
(`~/.tanit/history.jsonl`): it says what ran, when and how it ended.
They are two different things, and the gate
`bun run lint:cli-app-parity` watches that the parity map keeps telling
the truth.

### Preferences

| Section | What it does |
|---|---|
| **Settings** | Language, theme and preferences. |

Opening a project **opens a session** in the backend: it is scanned and
returns the summary the screen is drawn from. If the opening fails, the
app stays **closed**, not half open.

And opening a project is what **requests the data**: the endpoint list,
the services, the session history and the export preview are requested
from the backend at that moment. No section waits for somebody to press
a button: a screen that shows "zero results" when the project has
endpoints is a screen that lies.

### How the app is written

Every component lives in **three files**: `<name>.component.ts` (the
logic), `<name>.component.html` (the template) and
`<name>.component.scss` (the styles). The HTML inside a TypeScript
literal is reviewed by nobody — neither the highlighter nor the
formatter — and neither is the CSS; that is why they live in their own
file. The gate `bun run lint:angular-components` checks it.

The app tests (`bun run test:app`) **compile the components with the
Angular compiler**, just like the build does. Without that the tests
would mount bare classes, without templates: it is the difference
between checking the app and checking that the files can be imported.

### The languages of the app

The app speaks **English, Spanish and French**, and says so in the
**Settings** picker. The language changes **immediately**: every screen
follows the change, without reloading, and the document declares its
`lang` so that the browser and the screen reader know what it is
written in.

The words live in catalogues (`packages/app/src/app/core/i18n/locales/`),
not in the templates: a word written between tags comes out in English
even when the language is Spanish, and that is why the gate
`bun run lint:app-i18n` **does not allow it**. The gate also checks
that the three catalogues have exactly the same keys, that every
requested key exists in all of them and that none is left over.

Adding a language is **dropping a file** in that folder and running the
gate again: the catalogue is imported on its own and the list of
languages comes from the product's `BUNDLED_LOCALES`.

> The desktop app (`apisrc ui`) and this app are two different
> surfaces, with two different sets of languages: the first speaks
> fifteen, the second three. A half-translated catalogue is worse than
> none, so each one speaks its own in full.

---

## Starting up

```bash
apisrc ui
```

It opens in your browser, on `localhost`. It listens **on your machine
only**; it is not reachable from the network. To close it: **Ctrl-C** in
the terminal.

- `--port 5000` — uses that port instead of looking for a free one.
- `--no-open` — does not open the browser; it prints the URL and that
  is it.
- `--static-dir <path>` — serves the **compiled app** of that folder
  instead of the interface that goes inside the binary.

The terminal says whether it is serving bundled Angular, a build on disk
or the fallback interface. `--static-dir` selects a build on disk.

---

## The screen

### Project folder

The root, where the manifest lives (`package.json`, `go.mod`,
`composer.json`…). **View what was detected** shows the recognized
framework, how many endpoints there are, the base URL and whether a
login was detected — before generating anything.

### Output format

You can tick several at once. **Postman is ticked by default.**

| Format | What it is | Does Postman import it |
|---|---|---|
| `postman` | The Postman collection | **Yes** (it is its format) |
| `openapi` | OpenAPI 3.1 in YAML | Yes (with nuances; see below) |
| `insomnia` | The Insomnia format | Yes (v4) |
| `har` | HTTP Archive | Yes (via *Import* → *Raw text*) |
| `curl` | `curl` lines ready for the terminal | Yes (via *Import* → *Raw text*) |
| `bruno` | The Bruno format | **No** — it is of another application |

The right-hand column is what the interface itself says: the formats
Postman does not reimport are ticked **next to their checkbox**, not
buried in this documentation. `bruno` generates its files anyway — it
is a legitimate format — it is just that they are opened there, in
Bruno, and not in Postman.

#### The OpenAPI we emit and Postman

We emit `openapi: 3.1.0`. Checked with the parser that Postman's own
importer uses (`@apidevtools/swagger-parser`):

- The document **parses and validates** without errors.
- The same document, with the version changed to `3.0.3`, **also
  validates**.

The **Postman** collection — which is what most people need — is always
generated and does not depend on this. If the importer of your version
of Postman gets stuck on 3.1, the visible result is that the import of
`openapi` produces nothing there; the alternative path is to import that
same specification with a converter to 3.0, or to regenerate and keep
the native collection, which never fails.

### Framework

**Automatic detection** is the default, and it gets it right in the
vast majority of projects. The dropdown exists for a reason, with the
list that comes from the catalogue of supported frameworks:

- Monorepos with several APIs: the detection may pick the first one it
  finds.
- Dependencies with aliases or wrappers: the real framework does not
  show up where the detection looks for it.

When you force it, the list comes from the catalogue, the value is
validated before generating (an invented value gives an error **with the
valid list**, without writing anything halfway), and the generation
uses the same path as the CLI: `--framework <id>`. There is no second
implementation.

### Output folder

Empty by default: it is written to `<project>/tanit/`. If you choose
another folder —to gather several collections in one place, for
example— it is accepted, and the result tells you **the exact path**
where the collection ended up.

### Generate

It creates what is ticked and shows it: where the collection ended up,
how many requests and folders came out, the extra files (environments,
other formats) and the warnings. With the collection generated, follow
[POSTMAN.md](POSTMAN.md) to import it.

---

## Settings (the nut)

At the top right, the nut icon. It opens the settings **without
reloading the page**: whatever you had written in the form is still
there when you come back, and the focus returns to the nut for whoever
navigates with the keyboard.

### Language

Fifteen languages, plus the ones you drop in your user languages folder
(they are marked with ★: they win over the built-in one with the same
code). The change is visible **immediately**, without reloading,
including the texts and the reading direction for right-to-left
languages.

If you have never chosen one, the language of your browser is used; if
it is not among the available ones, English.

### Theme

**It follows the system**, light or dark. Choosing light or dark pins
the theme by hand and it wins over what the system asks for.

### It saves itself

There is no save button: **every change is saved when you touch it**,
in your user configuration folder. You close and open again: your
language and your theme are still there. A damaged settings file does
not prevent opening the tool: it is reported on the screen and the
default values are used.

On Linux the folder is `~/.config/tanit/`, on macOS
`~/Library/Application Support/tanit/` and on Windows
`%APPDATA%\tanit\`. The languages live there too: you can edit a
translation or add your own `<code>.json` and the interface will load
it on the next start.

---

## Short questions

**Can the interface use my API over the network?** It only opens pages
in your browser; the network requests are made by the generator on your
machine.

**Where is the settings save button?** It does not exist: it saves when
you touch it. Saving by accident is impossible; forgetting to save is
too.

**Why does `bruno` appear ticked differently?** Because Postman does
not import it: it is the format of another tool. We generate it anyway
because there are people who use both products.
