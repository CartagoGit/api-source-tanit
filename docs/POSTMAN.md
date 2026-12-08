# Importing into Postman

From the generated files to the first 200 response. Five minutes, without
knowing anything about Postman.

If you have not generated anything yet: [INSTALL.md](INSTALL.md). If you
prefer not to open a terminal: [UI.md](UI.md), the graphical interface.

---

## What you are going to import

`generate` leaves this in `tanit/`:

```
tanit/
├── my-api.postman_collection.json          ← THE COLLECTION (the endpoints)
├── my-api.local.postman_environment.json   ← ENVIRONMENT (baseUrl, credentials, token)
├── my-api.dev.postman_environment.json
├── my-api.staging.postman_environment.json
└── my-api.produccion.postman_environment.json
```

They are two different things and **you need both**:

| | What it is | What it carries |
|---|---|---|
| **Collection** | The endpoints | Folders, requests, bodies, headers |
| **Environment** | Where and with which credentials | `baseUrl`, `authUsername`, `authPassword`, `token` |

The collection uses `{{baseUrl}}` and `{{token}}`. Without the active
environment those variables are worth nothing and **every request fails**.
It is the number one mistake.

---

## Which format to choose, and what happens with each one in Postman

The generator produces six formats. **Not all of them are for Postman**,
and the interface itself distinguishes them so it does not sell one thing
as another:

| Format | Does Postman import it | How |
|---|---|---|
| `postman` | **Yes** | The main path: native v2.1 |
| `openapi` | **Yes, probably** | *Import* → file. See note 3.1 |
| `insomnia` | Yes | *Import* → file (Insomnia v4 export) |
| `har` | Yes | *Import* → *Raw text* tab and paste the JSON |
| `curl` | Yes | *Import* → *Raw text* tab, one line per request |
| `bruno` | **No** | It is the native format of [Bruno](https://www.usebruno.com/) |

`bruno` is not a failure: it is the format of another application, and it
is generated for whoever uses both. The interface marks it next to its
checkbox.

### The OpenAPI 3.1 note

We emit `openapi: 3.1.0`. Checked, not assumed: the document parses and
validates without errors with `@apidevtools/swagger-parser` — the parser
Postman's importer uses — and the same document validated as `3.0.3`
also passes. Postman's official importer has been irregular with 3.1
depending on the version: if yours does not bring it, the symptom is
that the import of the `openapi` produces nothing *in Postman* — not that
the generation fails. In that case: use the native collection
(`postman`), which does not depend on the importer, or convert the
specification to 3.0.

---

## Step 1 — Import

1. Open Postman.
2. **Import** button, at the top left, next to *New*.
3. **Drag the two files at once**: the `.postman_collection.json` and the
   environment you are going to use (usually `.local.`).
   Or press **Choose files** and select them.
4. Postman shows what it is going to import: a *Collection* and an
   *Environment*. Press **Import**.

```
┌─────────────────────────────────────────────┐
│  Import                                     │
│  ┌───────────────────────────────────────┐  │
│  │                                       │  │
│  │     Drag the files here               │  │
│  │              — or —                    │  │
│  │          [ Choose files ]             │  │
│  │                                       │  │
│  └───────────────────────────────────────┘  │
│                                             │
│  ✓ my-api.postman_collection.json           │
│      Collection · 24 requests               │
│  ✓ my-api.local.postman_environment.json    │
│      Environment · 5 variables              │
│                                             │
│                        [ Cancel ] [ Import ]│
└─────────────────────────────────────────────┘
```

The collection shows up in the left sidebar, under the **Collections**
tab.

---

## Step 2 — Activate the environment

**This is the step everybody skips.** Importing the environment does not
activate it.

At the top right there is a dropdown that says **No Environment**.
Open it and pick yours (`my-api.local`).

```
                                    ┌──────────────────────┐
                    ┌───────────────┤  No Environment    ▾ │  ← press here
                    │               └──────────────────────┘
                    ▼
        ┌────────────────────────┐
        │ ✓ my-api.local         │  ← and pick this one
        │   my-api.dev           │
        │   my-api.staging       │
        │   my-api.produccion    │
        └────────────────────────┘
```

To know whether it is right: open any request and hover over `{{baseUrl}}`
in the URL. A tooltip with the resolved value should come out.

- **Orange** with a value → correct.
- **Red** → the environment is not active, or that variable does not
  exist.

---

## Step 3 — Authenticate

If your API has a login, the collection already ships with the flow
assembled. **You do not have to copy any token.**

### 3.1 Put your credentials in

With the environment active, press the **eye** icon (👁) next to the
selector, and then **Edit**. Or go to **Environments** in the sidebar.

You will see:

| Variable | Type | Value |
|---|---|---|
| `baseUrl` | default | `http://localhost:8000/api` |
| `authUsername` | **secret** | *(empty)* |
| `authPassword` | **secret** | *(empty)* |
| `token` | **secret** | *(empty)* |

Fill `authUsername` and `authPassword` with a real user of your API.
Leave `token` empty: it fills itself in.

> They are marked as **secret**, so Postman does not include them when
> exporting or sharing the environment.

Save with **Ctrl+S** (or **Cmd+S**).

### 3.2 Run the Login

Open the **Auth** folder — it is the first one in the collection, on
purpose — and run the **Login** request with **Send**.

Its body already points at your variables:

```json
{
  "email": "{{authUsername}}",
  "password": "{{authPassword}}"
}
```

### 3.3 Check that the token was stored

In the response panel, **Test Results** tab: it should come out in green

```
PASS   Login returns a token
```

Go back to the environment: `token` already has a value.

**From here on you do not have to do anything else.** Every other
endpoint inherits `Authorization: Bearer {{token}}` from the collection.

The token is stored in the **environment**, not in collection variables,
so **it is still there when you close and reopen Postman**.

If your API has a *refresh* endpoint, it also captures the new token. If
it has *logout*, it clears it when it runs.

---

## Step 4 — Run any endpoint

Open a folder, pick a request, **Send**.

The endpoints with parameters in the route use variables (`{{id}}`), which
come with an example value. Change it in the environment, or directly in
the URL of that request.

The `POST` and `PUT` ones come with an example body derived from the
real validation rules of your code, with the right types and formats.
Edit it before sending.

---

## Regenerating without duplicating

When you change endpoints in your API:

```bash
apisrc generate
```

And import the `.postman_collection.json` again. Postman detects that it
already has that collection — by its id, which is stable — and **updates
it instead of creating another one**.

> If you come from a version before this fix, you may have several
> copies of the same collection. Delete them all but one, or delete them
> all and import again: from now on they are not duplicated.

What is **not** lost on reimport: the values of your environment. They
live in another file, and if you do not reimport it, it is not touched.

---

## When something fails

### `{{baseUrl}}` in red, or the URL comes out literal

The environment is not active. [Step 2](#step-2--activate-the-environment).

### `Could not send request` / `ECONNREFUSED`

Postman reached `{{baseUrl}}` but nobody is listening. Check that your
API is up and that the environment's `baseUrl` points at the right port.

### 401 everywhere, even after the login

In order:

1. Did the **Login** return 200? If it returned 401, the environment
   credentials are wrong.
2. Is the login's **Test Results** tab green? If it says
   `Token not found in the response`, your API returns it in a
   path that is not among the ones that are tried. The error message
   lists which ones were attempted; declare yours with `tokenResponsePath`
   in the config and regenerate.
3. Does the environment's `token` variable have a value?
4. Does your API expect `Bearer`, or a different scheme? The collection
   uses Bearer. If you use another one, change it in the collection's
   **Authorization** tab (it is inherited by every request).

### 404 on endpoints that do exist

Almost always it is the prefix. Look at the full URL Postman sends
(**Console** tab, bottom left) and compare it with the real one. If
there is an extra or a missing `/api`, adjust the environment's `baseUrl`.

### Endpoints are missing in the collection

It is not a Postman problem but a scanning one. See
[FRAMEWORKS.md](FRAMEWORKS.md) and the problems section of
[INSTALL.md](INSTALL.md#common-problems).

### I want to point at production

Import `mi-api.produccion.postman_environment.json` and change it in the
selector. The collection is the same; only `baseUrl` and the credentials
change.

---

## Working as a team

- **Share the collection**, not the environment. The environment carries
  credentials.
- Each person imports the environment once and puts their own values in.
- If you version the `.postman_collection.json` in the repo, the endpoint
  changes show up in the PR diffs. Its id is stable, so the diff only
  shows what really changed.
