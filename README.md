# Tanit

![Tanit · API Source Discovery](assets/images/tanit-banner.png)

**API Source Discovery** — descubre tu API desde el código fuente, genera
artefactos y sincroniza con Postman y otros. Sin anotaciones, sin
decoradores extra, sin levantar el servidor. Apuntas al directorio del
proyecto y sale un `.json` listo para importar.

Detecta el framework solo. Funciona con **25**:

| Framework | Detecta por | De dónde saca los bodies |
|---|---|---|
| Laravel | `artisan` + `composer.json` | FormRequests (`rules()`) |
| Symfony | `composer.json` con `symfony/framework-bundle` | `#[Assert\…]` |
| Express / Koa / Hapi | `package.json` con `express`, `@koa/router`, `@hapi/hapi` | zod y Joi |
| Fastify | `package.json` con `fastify` | el JSON Schema que va **dentro** de la ruta |
| Hono | `package.json` con `hono` | `@hono/zod-validator` |
| NestJS | `package.json` con `@nestjs/core` | `class-validator` en los DTO |
| Next.js | `package.json` con `next` | zod en el route handler |
| tRPC | `package.json` con `@trpc/server` | la forma de la ruta: `query` → GET, `mutation` → POST |
| GraphQL | un `.graphql` con `type Query` | el esquema: una request por operación |
| FastAPI | `requirements.txt` / `pyproject.toml` con `fastapi` | modelos Pydantic |
| Flask | `requirements.txt` / `pyproject.toml` con `flask` | esquemas de Marshmallow |
| Django / DRF | `manage.py` | serializers de DRF |
| Gin | `go.mod` con `gin-gonic/gin` | tags `binding:"required"` |
| Fiber | `go.mod` con `gofiber/fiber` | tags `validate:"…"` de go-playground |
| Rust (Actix / Rocket) | `Cargo.toml` con `actix-web` o `rocket` | `#[validate(…)]`, `Option<T>` como opcional |
| Spring Boot | `pom.xml` / `build.gradle` con Spring Boot | `jakarta.validation` |
| Ktor | `build.gradle` con `io.ktor` | — |
| ASP.NET Core | `*.csproj` con `Microsoft.AspNetCore.App` | Data Annotations |
| Rails | `Gemfile` con `rails` | `resources` expandido a sus acciones de API |
| Phoenix | `mix.exs` con `phoenix` | `scope` y `resources` del router |
| OpenAPI / Swagger | `openapi.yaml`, `openapi.json`, `swagger.*` | el propio spec |

La lista de verdad la imprime `apisrc --help`, que la lee del registro
de scanners. Esta tabla añade de dónde sale cada cosa.

Cuando la detección no puede acertar —un monorepo con el manifiesto en la
raíz, una dependencia con alias, un manifiesto que se genera en el
build— se lo puedes decir: `--framework <id>`.

Si tu proyecto ya publica un `openapi.yaml`, ese scanner cubre cualquier
framework aunque no esté en la lista.

---

## Empezar

```bash
# 1. Instalar (se distribuye en las releases de GitHub, no en npm)
bun add -g github:CartagoGit/api-source-tanit

# 2. Generar, desde la raíz de tu proyecto
apisrc generate

# 3. Importar en Postman el .json de tanit/
```

Guías completas: **[instalación](docs/INSTALL.md)** ·
**[por framework](docs/FRAMEWORKS.md)** ·
**[importar en Postman](docs/POSTMAN.md)**

---

## Qué genera

Contra `examples/example-express`:

```
tanit/
├── example-express.postman_collection.json     ← la colección
├── example-express.local.postman_environment.json
├── example-express.dev.postman_environment.json
├── example-express.staging.postman_environment.json
└── example-express.produccion.postman_environment.json
```

La colección trae:

- **Los endpoints agrupados en carpetas** por recurso, con la de
  autenticación primera.
- **Bodies de ejemplo** derivados de tus reglas de validación reales, con
  el tipo y el formato de cada campo.
- **Path params como variables** (`{{id}}`), con valor de ejemplo.
- **Auth Bearer** a nivel de colección, ya cableado.
- **Login que guarda el token solo** — ver abajo.
- **Un id estable**: regenerar y volver a importar **actualiza** la
  colección en Postman, no crea una copia.

## Autenticación sin copiar tokens

Si tu API expone un endpoint de login, la colección sale con el flujo ya
montado:

1. Rellenas `authUsername` y `authPassword` en el environment. Una vez.
2. Lanzas **Login**.
3. El token se guarda solo en `token` y el resto de endpoints lo usan.

El token va al environment, así que **sobrevive a cerrar Postman**. Si
tienes endpoint de refresh, también captura; si tienes logout, limpia.

No hay que configurar nada: el script prueba en ejecución los caminos
habituales de respuesta (`access_token`, `token`, `data.access_token`,
`accessToken`, `jwt`…). Si tu API lo devuelve en un sitio raro, se
declara con `tokenResponsePath` en el config.

---

## Comandos

```bash
apisrc generate    # genera la colección + environments
apisrc ui          # abre una interfaz web para usarlo sin terminal
apisrc list        # lista los endpoints detectados
apisrc stats       # cuántos endpoints por método y zona
apisrc check       # ¿la colección sigue sincronizada?
apisrc validate    # valida el JSON contra el schema v2.1.0
apisrc push        # sube la colección a tu workspace de Postman
apisrc watch       # regenera al vuelo mientras editas rutas
```

Los ocho, y solo esos ocho, son los que despacha el binario.

Flags principales:

| Flag | Para qué |
|---|---|
| `--project-root <ruta>` | Raíz del proyecto a escanear |
| `--basename <nombre>` | Nombre base de los ficheros de salida |
| `--output <ruta>` | Ruta completa del `.json` |
| `--envs <a,b,c>` | Qué environments generar |
| `--inspect` | Solo informa; no escribe nada |

Todas en [docs/INSTALL.md](docs/INSTALL.md#flags-y-variables-de-entorno).

---

## Sin terminal: la interfaz

```bash
apisrc ui
```

Levanta una interfaz web en `http://127.0.0.1:4771` —o el siguiente
puerto libre— y abre el navegador. Escucha **solo en este equipo**: no
es alcanzable desde la red.

Y solo contesta a su propia página. Escuchar en `127.0.0.1` no basta:
el servidor no es alcanzable desde fuera, pero sí desde el navegador de
quien lo ejecuta, así que cualquier web que visites mientras corre
podría hacerle peticiones. Cada arranque genera un testigo que va dentro
del HTML servido; una página de otro origen no puede leerlo.

Desde ahí se elige la carpeta del proyecto, se inspecciona antes de
escribir nada, y se genera en los formatos que se quieran. Llama al
mismo pipeline que el CLI: no es una segunda implementación que se
desincronice.

Los binarios del CLI pueden servir la app Angular en el navegador con
`apisrc ui`. Se generan en `dist/`.

```bash
bun run build:binary:linux
bun run build:binary:windows
bun run ui:binary:linux
```

Para abrir la ventana nativa desde Windows o WSL, ejecuta
`bun run ui:binary:windows`. El comando usa `dist/desktop/windows/Tanit.exe`
y su sidecar `apisrc.exe`. Si la pareja aún no existe, Windows puede
construirla con el toolchain de Tauri. Desde WSL, el comando abre la
pareja portable ya generada.

Para editar la interfaz Angular, ejecuta `bun run ui:dev`. El servidor
de desarrollo abre la app con la Application API y actualiza la pestaña
al guardar cambios. `bun run build:web` prepara los archivos para Apache
en `dist/web/browser/`. [Despliegue web](docs/UI.md#servir-el-build-con-apache).

Y para usarla sin instalar nada de Node hay instaladores nativos que
abren esa misma interfaz en su propia ventana:

```bash
bun run desktop:build:linux    # .deb + .AppImage
bun run desktop:build:mac      # .dmg + .app
bun run desktop:build:windows  # .msi + .exe
```

Cada plataforma solo construye la suya —cada instalador exige el SDK de
su sistema—; los tres a la vez salen de CI.

- Cómo instalarlos: [docs/DESKTOP-INSTALL.md](docs/DESKTOP-INSTALL.md)
- Cómo publicarlos: [docs/DESKTOP-PUBLISH.md](docs/DESKTOP-PUBLISH.md)

---

## Configuración (opcional)

Funciona sin configurar nada. Guarda tu configuración en
`examples/<proyecto>/config.constant.ts` dentro del proyecto para que Tanit
la detecte. En el CLI puedes indicar otra ubicación con `--config` al
generar o subir una colección. Puedes personalizar el nombre, la URL base
por entorno y el agrupado en carpetas. Consulta el
[ejemplo de configuración](examples/example-app/config.constant.ts).

La identidad automática de la colección se basa en la carpeta real del
proyecto y el servicio seleccionado. Repetir el análisis en la misma
ubicación conserva el ID aunque cambie el nombre visible. Si mueves el
proyecto, lo clonas en otra carpeta o cambias entre rutas nativas de Windows
y WSL, la identidad automática puede cambiar.

Para conservar una colección ya importada en Postman, copia su
`info._postman_id` al campo `collectionId` de la configuración antes de
generar o subir de nuevo. Usa ese mismo valor si quieres compartir la
identidad entre ubicaciones o sistemas.

---

## Desarrollo

Para ejecutar con Node el toolchain de Angular y las herramientas de
empaquetado del repositorio, usa Node 22.12 o una versión LTS posterior.
Los parches de desarrollo de `pacote` y `node-gyp` adaptan sus llamadas
a la API de streams de `tar` 8, que requiere Node 22.

```bash
bun install
bun run validate     # el gate: typecheck + lint + tests + generación real
```

`bun run validate` es lo único que hay que pasar. Encadena:

| Paso | Qué comprueba |
|---|---|
| `typecheck` | `tsc --noEmit` |
| `lint:tools` | los tools del plugin MCP no leen `process.env` |
| `test` | la suite completa |
| `validate:examples` | genera de verdad los 25 proyectos de `examples/` y valida cada colección |

Y aparte, antes de publicar:

```bash
bun run validate:package   # empaqueta, instala en un proyecto limpio y ejecuta el binario
```

Contribuir: [CONTRIBUTING.md](CONTRIBUTING.md).
Estado y decisiones: [auditorías canónicas](docs/delendai/proposals/INDEX.md) y
[propuestas](docs/delendai/proposals/).

---

## Licencia

MIT.
