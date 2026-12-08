# CI

## Branch protection

El gate [scripts/gates/branch-protection.script.ts](../scripts/gates/branch-protection.script.ts) comprueba la política real de GitHub para **las dos ramas que la política declara** — la de integración y la de release — y para cualquier rama `release/*` que exista en el repositorio. Los nombres no están escritos en el script: salen de `development.branches` en [delendai.config.json](../delendai.config.json), y si el bloque falta el gate **se niega a arrancar** en vez de proteger unos nombres inventados — un gate que se supone a su propia expectativa pasa lo que encuentra.

La validación exige dos cosas:

1. `protected=true`
2. `required_status_checks.contexts` contiene los checks que la política declara en `development.integration.requiredChecks` — hoy, uno: `ci-summary`

Además, cada rama se compara con **el número de aprobaciones que le toca por su papel**:

| Rama | Aprobaciones | De dónde sale |
| --- | --- | --- |
| Integración (`develop`) | `development.integration.requiredApprovals` | integra de forma autónoma |
| Release (`main`) | `development.integration.releaseRequiredApprovals` | es donde se corta una versión: la puerta se cierra hasta que alguien ha mirado |

Una rama de release protegida con **menos** aprobaciones de las que la política declara es una rama por la que una versión puede salir sin que nadie la haya mirado; el gate falla y dice las dos cifras —las que pide la rama y las que declara la política—. La comparación es por rama, no por repositorio: `develop` y `main` son el mismo repositorio con dos trabajos distintos, y no tienen la misma puerta. Las ramas `release/*` siguen el conteo de integración: no son la rama de corte, son otra puerta.

> Esto no es hipotético: `main` estuvo rojo porque exigía historia lineal mientras la política declara `mergeMethod: "merge"`. Un squash aplana la historia y deja fuera del árbol los commits que `lint:proposals` audita, así que `shippedIn` dejan de ser ancestros de `HEAD` y el gate falla con 166 referencias inalcanzables. El gate compara ahora, en cada rama, la historia lineal, el force-push y el borrado con lo que la política declara, y el método de merge con lo que declara **el repositorio** —que es donde vive ese interruptor—. Cuando divergen, el mensaje dice **qué** diverge y **qué hacer**: proteger la rama —o el repositorio, que es donde vive el método de merge— con la política, o cambiar la política.

El job `ci-summary` usa [scripts/gates/ci-summary.script.ts](../scripts/gates/ci-summary.script.ts)
y devuelve `exit 1` cuando cualquier job requerido termina en `failure`, `cancelled` o `skipped`.
También existe el workflow [ci-summary.yml](../.github/workflows/ci-summary.yml), que conserva un
check visible para la conclusión final del workflow `validate`.

### Cuándo se ejecuta

El job `branch-protection` del workflow [validate.yml](../.github/workflows/validate.yml) ya no está atado a `develop`: corre en cualquier push a una rama. Vigilar una sola rama dejaba las otras sin vigilancia: una rama de release mal protegida se enteraba el día de la promoción, cuando ya era tarde para corregirla sin historial roto.

El workflow se dispara en `main` y en `develop`, así que el gate llega a ejecutarse sobre la rama donde se corta una versión. Los dos hechos van juntos y los dos tienen su test: si la lista de ramas que el gate decide mirar dejara fuera la de release, el gate dejaría de mirarla; y si el `if` del job volviera a mirar sólo `develop`, el gate no llegaría a ejecutarse sobre `main`. En los dos casos la CI seguiría en verde mientras la rama de release queda sin vigilar.

## El ciclo de las ramas: develop → main → develop

Hay dos ramas con dos trabajos distintos. `develop` es donde se trabaja;
`main` es donde se corta una versión. Y el trabajo va **en las dos
direcciones**:

```
develop ──promoción──▶ main ──rehidratación──▶ develop
```

La **promoción** es un PR de `develop` a `main`, y es una decisión que se
revisa: `main` pide una aprobación, y por eso el bot de auto-aprobación la
da cuando el PR lo firma el dueño y la validación está verde.

La **rehidratación** es lo que faltaba. Sin ella, `main` se queda con
commits que `develop` no tiene, y la promoción siguiente choca:
`requireLatestIntegration` —el `strict` de los checks requeridos— exige
que la rama que se promueve **contenga** a la que se promueve hacia. El
síntoma era un PR de promoción en `dirty` sin explicación, y un `main`
en rojo porque el squash de la promoción anterior había dejado fuera del
árbol los commits que `lint:proposals` audita.

El workflow [rehydrate-develop.yml](../.github/workflows/rehydrate-develop.yml)
cierra el ciclo solo: se dispara en cada `push` a `main`, y si `develop` no
contiene a `main`, prepara una rama, le fusiona `main` con un merge commit,
abre un PR contra `develop` y activa el auto-merge.

Tres decisiones que no son obvias:

- **Es un PR, no un push.** `develop` es una rama protegida: un push
  directo lo rechaza con *"Changes must be made through a pull
  request"*. Y el auto-merge no necesita aprobación aquí, porque
  `develop` pide **cero** aprobaciones: le basta con que `ci-summary`
  esté en verde.

- **El árbol no cambia.** `main` no tiene nada que `develop` no tenga ya:
  su commit es un squash de commits que `develop` conserva en su
  historia, y tras una promoción con merge commit su árbol es el árbol
  que `develop` tenía en ese momento. La fusión usa la estrategia
  `ours`: toma el árbol de `develop` y registra `main` como segundo
  padre. Lo que se recupera es el **linaje**, que es lo que se estaba
  perdiendo. Antes de fusionar, el workflow **comprueba** que el árbol
  de `main` existe en la historia de `develop`; si no existe —alguien
  reescribió `main` por la fuerza—, el workflow para con el motivo en
  vez de traer contenido que faltaba sin que nadie lo mire.

- **El workflow termina en verde cuando el ciclo está cerrado**, no
  cuando el PR existe. Espera a que el PR se integre, borra la rama de
  un solo uso y vuelve a comprobar el invariante. Un verde que sólo
  significara "abrí un PR" mentiría sobre lo que el workflow promete.

`tests/cli/rehydrate-develop.spec.ts` vigila las tres cosas que pueden
romperse en silencio: que deje de dispararse, que empuje a donde no
debe, y que se dé por bueno sin haber rehidratado nada.
### El YAML de los workflows

Un workflow con el YAML roto **no falla donde se ve**. GitHub lo
ejecuta con el **nombre del fichero** en vez del suyo, pierde sus
filtros de disparador —se pone a correr en cada push de cada rama— y
muere con un error de sintaxis en un log que nadie mira. El
`ci-summary` sigue verde: el workflow que debía hacer un trabajo se
limita a no hacerlo, y nada en el repositorio dice que eso esté
pasando.

El gate [scripts/gates/lint-workflows.script.ts](../scripts/gates/lint-workflows.script.ts)
comprueba que **todos** los workflows parsean y que tienen `name`,
`on` y `jobs`. Sin `name`, GitHub muestra el nombre del fichero y el
workflow pasa desapercibido; sin `on`, no se dispara por nada; sin
`jobs`, no hace nada.

Pasó con `rehydrate-develop.yml`: el cuerpo del pull request iba en
un argumento con comillas y su continuación **no** estaba indentada,
así que YAML la leía como claves nuevas. El workflow se ejecutó en
cada push de cada rama y nunca rehidrató nada. El gate que ya
vigilaba el `ci-summary` no lo veía, porque el `ci-summary` era
verde: el workflow roto no participaba en él.

### Lo que el repo ejecuta tiene que estar declarado

`bunx <herramienta>` usa el binario local si lo encuentra; si no, **lo
baja del registro**. La segunda es la que rompe la reproducibilidad: el
lockfile deja de decidir qué se ejecuta, y el gate empieza a depender
del día.

Pasó con `typescript`. El proyecto no lo declaraba —sólo aparecía como
`peerDependency` de tres paquetes de Angular—, así que `bunx tsc` se
bajó la **7.0.2**, y el typecheck falló con un `TS2321` en
`vitest.config.ts` que no era de los tipos: el compilador era otro, no
el del lockfile. En la CI, donde `bun install --frozen-lockfile` deja
el enlace hoisted, se usaba la 5.9.3 y todo pasaba. El mismo repo, el
mismo commit, dos veredictos.

El gate [scripts/gates/lint-bun-ci.script.ts](../scripts/gates/lint-bun-ci.script.ts)
exige de toda herramienta que el repo invoque por su nombre:

- **que esté declarada** en `package.json` — si no, `bunx` la baja del
  registro y el lockfile deja de decidir qué se ejecuta;
- **que la versión sea la que fija el lockfile** — el `package.json` y
  el `bun.lock` tienen que pedir lo mismo, o `bun install
  --frozen-lockfile` falla;
- y, para el compilador, **que la versión sea exacta**: con un rango
  (`^5.9.3`), un `bun update` cambia el veredicto del typecheck sin
  que cambie una línea del repo. Fijado, el veredicto es del código.

Una herramienta que el gate no conoce se avisa: la decisión "esta
herramienta la trae el paquete X" queda escrita en `BINARY_TO_PACKAGE`,
y no adivinada.

## Ruleset

El workflow manual `integration-delendai` puede crear o actualizar el ruleset
`develop-required-checks` mediante `gh api`. Requiere el secreto `REPO_ADMIN_TOKEN` con permiso
de administración del repositorio. Sin ese secreto sólo emite un warning y no cambia GitHub.

Para promover la protección: ejecuta `integration-delendai` con `workflow_dispatch`, verifica
`bun run ci:branch-protection` y confirma que las ramas que declara la política exigen el check que la política nombra. En una emergencia
(rotación de secretos o incidente de infraestructura), un administrador puede usar el bypass
temporal del ruleset, documentar el motivo y retirarlo inmediatamente después del arreglo.

Si falta la protección, si faltan checks o si la rama o la API responden `404`, el gate falla con un mensaje explícito.

## Dependabot

[`.github/dependabot.yml`](../.github/dependabot.yml) es la configuración
de las dependencias que **se actualizan solas**. Tres decisiones que no
son obvias:

**Vigila las dos ramas.** Cada entrada declara
`target-branch: [main, develop]`. Sin eso, Dependabot abre sus PR
contra la rama por defecto —`main`— y `develop` se congela: un bump
que llega a `main` tarda una release entera en volver. Y no es una
cuestión de estilo: el grafo de dependencias que alimenta las
**alertas** se construye desde la rama por defecto, así que una
vulnerabilidad corregida en `develop` sigue parpadeando en la pestaña
de seguridad hasta que el arreglo llega a `main`.

**No vigila los ejemplos ni las fixtures, y hay un test que lo
impide.** Sus `package.json` son de muestra: 50+ proyectos que nadie
instala. El grafo de dependencias **no admite exclusiones** —los
escanea todos—, así que lo único que se puede hacer es que esos
manifiestos **declaren la versión que un proyecto real declararía
hoy**. `tests/cli/dependabot.spec.ts` lo sostiene con su tabla de
pisos: si un manifiesto de muestra vuelve a una versión con alertas
abiertas, el test **falla en el commit**, en vez de esperar a que
GitHub reconstruya el grafo días después y en otra rama. Un PR de
Dependabot sobre un ejemplo no llega nunca antes.

**Consecuencia:** arreglar una vulnerabilidad en `develop` **no** cierra
la alerta; la cierra el arreglo en `main`. Por eso promover `develop`
a `main` es también una operación de seguridad.

## Las releases

`develop` es donde se trabaja. `main` es donde **sale una versión**:
cada PR de `develop` a `main` corta una versión. Por eso el tag se
pone sobre `main`, y por eso los workflows de release sólo se
disparan desde ahí.

| Workflow | Cuándo | Qué hace |
|---|---|---|
| `release-cut` | Al empujar un tag `v*.*.*` | Crea la release de GitHub. Comprueba que el tag diga lo mismo que la versión del repo, saca las notas del CHANGELOG y marca la release como prerelease si el canal lo dice. |
| `release-binaries` | Al empujar el mismo tag | Compila el ejecutable autocontenido por plataforma y lo adjunta. |
| `release-desktop` | Al empujar el mismo tag | Compila los instaladores nativos por plataforma. Con `release.sign=false` —lo de hoy— los construye pero no publica nada. |

**Los tres escuchan el tag, no el evento `release`.** No es un
detalle: `release-cut` crea la release con `GITHUB_TOKEN`, y **los
eventos que dispara el propio `GITHUB_TOKEN` no crean ejecuciones
nuevas**. Con los workflows escuchando a `release: [published,
prereleased]`, la release se creaba bien —con sus notas y su marca de
prerelease— y **nadie adjuntaba los binarios**: la release salía
vacía, sin que ningún check fallara ni una línea del log lo dijera.
El tag sí lo empuja una persona, y eso GitHub lo dispara siempre.

`tests/release/release-workflows.spec.ts` vigila la regla.

**El canal lo decide el prefijo de la versión**, no el workflow.
`lint:release-channel` es la fuente: `release-cut` **pregunta** con
`--print-channel` en vez de decidir por su cuenta. Si el workflow
decidiera él, un día se desincronizaría del gate y una release
estable acabaría marcando un alfa.

**Las notas salen del CHANGELOG.** La sección de la versión **es** las
notas de la release; `scripts/release/release-notes.mjs` la extraa y
`release-cut` **para** si no la encuentra. Una release sin notas es
una release que dice "no hay nada".

**Los tres arrancan a la vez.** La release la crea `release-cut`, así
que los otros dos **esperan a que exista** antes de tocarla. Sin la
espera, adjuntar es un error de forma ("release not found") y no de
contenido.

**No hay publicación en npm.** La distribución es la release de GitHub:
el ejecutable autocontenido, que no necesita Bun ni Node en la máquina
destino. Publicar en npm es irreversible, y no había ninguna decisión
detrás de hacerlo.

## La auto-aprobación

`main` exige **una aprobación** y `enforce_admins` está activo: ni el
autor del PR ni un administrador pueden saltársela. Eso está bien
puesto —es la puerta que separa una release de un descuido—, pero en un
proyecto de una sola persona se convierte en un formality: hay que
pulsar un botón para aprobarse a uno mismo. Y GitHub **no** permite
aprobar el propio PR (`Can not approve your own pull request`): es regla
de la plataforma, no configuración.

El workflow [auto-approve.yml](../.github/workflows/auto-approve.yml) lo
resuelve con **otra identidad**: `github-actions[bot]`, que no es el
autor del PR. La aprobación **no** es ciega; sólo ocurre cuando:

1. el autor es el dueño del repositorio (`github.repository_owner`,
   por defecto `CartagoGit`), y
2. el check `ci-summary` —el que resume todos los jobs de validación—
   ha terminado en `success`.

Un PR de otra persona sigue necesitando una aprobación humana de
verdad. El workflow también activa el auto-merge con **merge commit**,
en las dos ramas.

> **Por qué merge y nunca squash.** La política declarada en
> `delendai.config.json` es `mergeMethod: "merge"`. No es un detalle
> de estilo: el gate `lint:proposals` exige que cada `shippedIn` de una
> propuesta cerrada sea **ancestro de HEAD** — es la auditoría de que
> la evidencia del cierre está en la historia. Un squash aplana la
> historia y esos commits dejan de ser ancestros: el gate falla con
> 166 `shippedIn` inalcanzables y la rama queda en rojo. Por eso la
> primera promoción —que se hizo con squash— dejó `main` en rojo, y
> el alfa se cortó desde una rama que ya no estaba verde.
>
> El auto-merge se activa por **GraphQL**
> (`enablePullRequestAutoMerge`, con `mergeMethod: MERGE` y la
> guardia `expectedHeadOid`) y no por
> `github.rest.pulls.enableAutoMerge`: ese método **no existe** en la
> versión de Octokit que trae `github-script@v9`, y la llamada moría
> con "enableAutoMerge is not a function". El PR quedaba aprobado y
> sin auto-merge, esperando a un humano que no hacía falta.

> El dueño se lee de `github.repository_owner` y no de `env`, porque el
> contexto `env` **no** existe en `jobs.<job_id>.if`: ahí sólo hay
> `github`, `needs`, `vars` e `inputs`. Con `env` la comparación nunca
> casaba y el workflow no hacía nada, en silencio. Antes se leía de
> `vars.OWNER`, y el repositorio **no declara ninguna variable**: la
> referencia no tenía a qué agarrarse.

### La política de eventos: por qué el bot no arrancaba

GitHub **bloquea `pull_request_target` en los repositorios públicos por
defecto**. Un workflow que lo use **no arranca nunca**: no falla, no
pone ningún check en rojo, no aparece en la lista de checks. La
anotación del run lo dice literal —*"GitHub restricts
`pull_request_target` on public repositories by default. To allow the
event trigger, configure an Actions policy"*— y el efecto se ve desde
fuera: el PR se queda esperando una aprobación que no llega, con
`ci-summary` en verde.

Medido el 2026-12-07: de los 100 runs de `auto-approve` que GitHub
tiene registrados, 43 terminan en `startup_failure`, y el primero es
del 2026-12-04 —tres días después de que la política por defecto
pasara de `evaluate` a `active`. El workflow ya no miraba
`vars.OWNER` para nada: el trigger estaba bien, y el evento no
dejaba dispararse.

La política vive en el repositorio de GitHub, no en un commit: es
configuración del host. Lo que sí vive en el repo es la **declaración**
de lo que el repositorio permite,
[`.github/actions-policy.json`](../.github/actions-policy.json), y de
ella se alimentan dos cosas:

- `bun run lint:actions-event-policy` — comprueba **sin red** que la
  declaración está en `active`, que permite `pull_request_target` y
  que cubre todos los workflows que lo usan. Es un gate de `lint`, así
  que se corre en cada push y en local: un gate que necesita token es
  un gate que nadie corre.
- `bun run ci:actions-policy` — aplica la declaración contra el
  repositorio real. Es **idempotente**: aplicarla dos veces deja una
  sola política.

`tests/scripts-gates/actions-event-policy.spec.ts` vigila las cuatro
cosas que pueden romperse sin que nadie se entere: que falte la
declaración, que no permita el evento, que un workflow con el evento
quede fuera de la cobertura, y que aplicar la política dos veces no
deje dos políticas.

### El workflow que se ejecuta es el de la rama por defecto

Un workflow que dispara `pull_request_target` **se carga en el contexto
de la rama por defecto** del repositorio —aquí `main`, la de release—,
no en el de la rama base del PR. La documentación de GitHub lo dice
así: para `pull_request_target`, `GITHUB_REF` es la rama por defecto.

Medido el 2026-12-07 en los PR #366 y #370 —los dos con base
`develop`—, los dos runs descargaron `actions/github-script@v7`, y
`v7` solo existe en la copia de `main` (`develop` declara `v9` desde
el 2026-12-01).

La consecuencia es que **el bot de auto-aprobación ejecuta la copia de
`main`**. Con la copia vieja el bot aprobaba el PR (eso funciona) pero
el paso de auto-merge moría en rojo: GitHub rechaza la mutación con
`Pull request is in unstable status` —el PR está `unstable` porque el
check del propio bot sigue en curso— y el guard que captura ese
refusal solo existía en `develop`.

`bun run lint:default-branch-workflow` **informa** de esa divergencia:
compara, con `git show`, la copia de la rama por defecto y la de la
de integración de todos los workflows con `pull_request_target`, y
nombra el fichero y las ramas implicadas. No falla, porque mientras la
promoción no llegue a `main` fallar dejaría `develop` en rojo por una
causa que no se puede arreglar desde `develop`; con `--strict` sí
falla.

El arreglo de fondo es la **promoción a `main`**, que es lo que lleva
la copia vigente del workflow y de paso las dependencias sin avisos de
seguridad. `main` no admite un arreglo parcial: su árbol propio falla
la auditoría de seguridad por el aviso crítico de `cross-spawn`
`7.0.6`, y su `package.json` no referencia los ficheros que `develop`
tiene.

`tests/cli/auto-approve.spec.ts` vigila las cuatro cosas que pueden
romperse sin que nadie se entere: que deje de mirar el autor, que deje
de esperar a la validación, que el merge deje de ser un squash, y que
el auto-merge se pida por el endpoint REST.

## Ejecución real

Para consultar GitHub de verdad hacen falta estas variables de entorno:

- `GITHUB_TOKEN`
- `GITHUB_REPOSITORY` con formato `owner/repo`

Ejemplo:

```bash
GITHUB_TOKEN=... \
GITHUB_REPOSITORY=CartagoGit/api-source-tanit \
bun run scripts/gates/branch-protection.script.ts
```

Sin esas variables, el script falla de forma intencional y explica que el modo real necesita credenciales. Los tests no usan credenciales reales: llaman a `validateBranchProtection()` con `fetch` y `baseUrl` inyectables.