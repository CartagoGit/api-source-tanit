# Frontend HTTP analysis coverage

Tanit reads frontend source locally and reports the HTTP calls it can prove from syntax, imports and bindings. The CLI, Application API and DelendAI MCP use the same report. A detected framework, a version resolved from a lockfile and an analyzed HTTP call are separate facts. A compiler version in this reference identifies the fixture environment.

## Verified source forms

| Source form | HTTP evidence covered | Verification boundary |
| --- | --- | --- |
| JavaScript and TypeScript | Direct Fetch, selected Axios calls, native XMLHttpRequest with a proven open/send sequence, and configured module receivers. Statically proved strings and constant expressions can supply paths. | Runtime URLs, substituted clients and unresolved aliases remain uncertain. |
| JSX and TSX | The same call analysis inside JavaScript or TypeScript expressions, including event callbacks. | The fixtures establish parser coverage. React and Solid runtime versions have separate compatibility boundaries. |
| Angular component TypeScript | Instance members tied to an import of `@angular/common/http` through constructor injection or `inject()`. Explicit instance calls include verb methods and `request()`. | The receiver, method and URL need independent evidence. The fixtures exercise the receiver independently of component state. |
| Angular external HTML | Direct named event calls on a proven `HttpClient` member when the template is linked to one component. | The Angular compiler under test is 20.3.30. Ambiguous ownership, unsupported expressions and changed source spans retain diagnostics. |
| Vue single-file component scripts | Tested inline JS and TS include classic and setup script blocks, plus paired blocks of the same language with shared imports and isolated declarations. | The real Vue compiler check uses 3.5.46. Unsupported or conflicting script forms retain diagnostics. |
| Vue single-file component templates | Direct named events on an Axios import or configured module receiver visible through `<script setup>`, including a supported paired classic import. | The real Vue compiler check uses 3.5.46. Scoped slots, loops, delegated handlers and receivers without evidence retain diagnostics. |

Check the focused fixtures for the source forms and their failure modes. The project proposals record the compiler and three-carrier receipts where a source form requires runtime-specific interpretation. [Frontend analyzer fixtures](../tests/core/client-consumption.spec.ts)

## Pairing concrete URLs with backend routes

A concrete call can match a declared standalone path segment such as
`/users/{id}` or `/users/{{id}}`. A literal route wins within the selected
service. If several selected services still match, Tanit reports the alternatives
as ambiguous. The match observes method, known host and literal path segments.
Where a matched operation has a supported OpenAPI JSON declaration, both its
request and its response can be compared through the same route identity.

The backend root identifies the selected project. Within it, service IDs
come from relative workspace folders or the framework at the project root.
The same project retains its IDs when mounted in Windows and WSL or copied
to another folder. A previously saved link can use its legacy ID when it
identifies one service. Ambiguous legacy IDs require a new selection.

## Transport and version boundaries

- **Fetch.** The recognizer tests direct calls, literal and statically derived URLs and known options. The separately enabled request-contract comparison covers a literal JSON body with an explicit content type and a supported OpenAPI declaration.
- **Axios.** Fixtures cover known ES imports, a verified CommonJS require, verb methods and explicit request configuration. A narrow, separately enabled response comparison covers an inline type argument on `get` and a supported OpenAPI response declaration. The call tests exercise the static API shapes they name.
- **Configured client.** A declared receiver can prove a direct method call when its import matches the configured module or when it is an explicitly configured global with no local binding. The unresolved status preserves an alias or receiver the scanner cannot verify.
- **XMLHttpRequest.** The analyzer checks a direct native constructor, its own `open(method, url)` and an adjacent `send()` on the same receiver. Dynamic values, reassigned receivers, intervening statements and callback-dependent sequences keep the result uncertain.
- **AngularJS $http.** Explicit array injection on a verified AngularJS module maps the annotated service to its callback parameter. Fixtures pin AngularJS 1.x and exercise shorthand verbs and static configuration calls. Unannotated parameters, reassignments, unrelated registrations and dynamic options do not confirm requests.
- **Angular HttpClient.** Angular-owned receivers are recognized by provenance of the binding. AngularJS `$http` is reported separately.
- **jQuery AJAX.** The analyzer recognizes package default imports, direct CommonJS requires, locally bound const aliases and explicitly declared browser globals. It checks static `ajax(settings)` and `ajax(url, settings)` plus positional `get` and `post`. Shadowing, conflicting settings, JSONP and detected transport reconfiguration preserve uncertainty. Fixtures pin jQuery 1.12.4, 3.7.1 and 4.0.0. [jQuery AJAX API](https://api.jquery.com/jQuery.ajax/)
- **Svelte.** Component scripts use the common JS/TS recognizers and retain their original file and position. Fixtures cover the Svelte 4.2.20 `context="module"` form and Svelte 5.59.2 `module` and `lang="ts"` forms. The instance can see module imports and shadowing. URL values that depend on an initializer in another script remain unresolved. Event expressions and generated markup scopes report `unsupported-template`; external scripts and unsupported script languages remain outside component analysis. [Svelte component files](https://svelte.dev/docs/svelte/svelte-files)
- **Pending validation.** Astro, legacy Vue template bindings and further React, Solid and Angular version checks each have dedicated follow-up slices. JS or TS call forms inside already supported carriers continue to use the common recognizers.

A known request mechanism can still have an unknown route. An observed route can still have an unknown body contract. This lets you compare code evidence without attributing a dynamic call or an unresolved schema to an operation. [Client analysis and comparison commands](CLI.md#client-api-consumption)
