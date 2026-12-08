#!/usr/bin/env bun
/**
 * `bun run lint:dead-components` — ningún componente Angular sin uso.
 *
 * Por qué existe
 * ──────────────
 * Dos componentes enteros de la app estaban **huérfanos**:
 * `tanit-button` y `tanit-empty-state`. Ninguna plantilla los usaba.
 *
 * El gate que ya existía no los veía, y no por un fallo suyo: un
 * componente huérfano **reclama sus propios ficheros**. `lint:angular-components`
 * comprueba que cada `.html` y cada `.scss` pertenezca a un
 * componente, y el `button.component.html` del componente huérfano
 * pertenece a su propio `.ts`. Los tres ficheros pasan el gate y el
 * gate no tiene nada que decir. El componente muerto se camuflaba
 * detrás de su propio declaring.
 *
 * Mientras tanto, el `tanit-button` encima llevaba un testigo: cuarenta
 * plantillas usaban `class="tanit-button"` —una clase de CSS— y el
 * nombre del componente se confundía con el de la clase. Por eso este
 * gate busca **etiquetas** (`<tanit-button>`) y no el nombre a secas.
 *
 * ## Qué cuenta como uso
 *
 * - Un selector de elemento (`tanit-boton`) cuenta cuando aparece
 *   como etiqueta: `<tanit-boton>`. Una clase de CSS con el mismo
 *   nombre **no** cuenta.
 * - Un selector de atributo (`[miAttr]`) cuenta cuando el atributo
 *   aparece en la plantilla.
 * - Un selector de clase (`.mi-clase`) cuenta cuando la clase aparece
 *   dentro de un `class="..."`.
 * - **Una clase que el código importa**: un componente del que otro
 *   fichero de la app —uno que no sea su propio `.ts` ni un
 *   `.spec.ts`— **importa** por su clase cuenta como usado. La app
 *   no siempre monta un componente desde una plantilla: las
 *   secciones de la navegación se montan con `ngComponentOutlet`, y
 *   el módulo que las registra las importa por su clase. Sin esta
 *   regla, el gate llamaría "código muerto" a quince componentes que
 *   la app monta delante de quien la usa.
 *
 *   El uso se resuelve por el **fichero** que se importa, no por el
 *   nombre de la clase: dos componentes distintos pueden llamarse
 *   igual, y el que se importa es el que cuenta.
 *
 * ## Qué cuenta como plantilla
 *
 * Todos los `.html` de la app —incluido el `index.html` que monta la
 * raíz— y las plantillas escritas dentro de un `.ts`.
 *
 * Los `.spec.ts` **no** cuentan: un test que monta un componente en su
 * `TestBed` no lo convierte en código de producto.
 *
 * ## La trampa del componente huérfano
 *
 * Un componente no se usa a sí mismo: su plantilla propia no cuenta
 * como uso de su selector. Y dos componentes pueden llamarse igual sin
 * ser el mismo, así que el gate identifica a cada componente por su
 * **fichero** y busca usos por **selector**, que es lo único que una
 * plantilla puede nombrar.
 *
 * Uso:
 *   bun run lint:dead-components
 *   bun run lint:dead-components --dir=packages/app/src
 */
import { readFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";

import { REPO_ROOT, fromRoot } from "../helpers/root.helper.js";
import { collectFiles } from "../helpers/walk.helper.js";

/** La app Angular: donde viven los componentes que este gate vigila. */
export const APP_SRC = fromRoot("packages/app/src");

/**
 * Un componente Angular que ninguna plantilla usa.
 */
export interface IDeadComponent {
  /** El `.ts` del componente, con la ruta relativa a la raíz del repo. */
  readonly file: string;
  /** Los selectores que declara el decorador, separados por comas. */
  readonly selector: string;
}

/**
 * Un componente y lo que hace falta para decidir si está vivo.
 */
interface IComponent {
  /** El `.ts` del componente. */
  readonly file: string;
  /** Los selectores que declara el decorador. */
  readonly selectors: readonly string[];
  /** El nombre de la clase que declara, si lo declara. */
  readonly className: string | undefined;
  /**
   * Las plantillas que le pertenecen y que, por tanto, no cuentan
   * como uso de sus propios selectores.
   */
  readonly ownTemplates: ReadonlySet<string>;
}

/**
 * Lo que usa una plantilla: etiquetas, atributos y clases.
 */
interface ITemplateUsage {
  readonly tags: ReadonlySet<string>;
  readonly attributes: ReadonlySet<string>;
  readonly classes: ReadonlySet<string>;
}

/**
 * El resultado del gate sobre un árbol de la app.
 */
interface IScan {
  /** Cuántos componentes hay en total. */
  readonly total: number;
  /** Los que ninguna plantilla usa. */
  readonly dead: readonly IDeadComponent[];
}

/**
 * Los selectores que declara un componente.
 *
 * Se leen del decorador y no del nombre de la clase: es el decorador
 * lo que una plantilla puede nombrar. Un componente puede declarar
 * más de uno (`"tanit-lista, tanit-tabla"`).
 */
export function parseSelectors(source: string): readonly string[] {
  const match = /(?:^|[\s{,])selector[ \t]*:[ \t]*(?:"([^"]*)"|'([^']*)')/m.exec(source);
  if (!match) return [];
  return (match[1] ?? match[2] ?? "")
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

/**
 * Los nombres de etiqueta que aparecen en una plantilla.
 */
function tagsOf(template: string): ReadonlySet<string> {
  const names = new Set<string>();
  for (const match of template.matchAll(/<\/?([a-zA-Z][\w-]*)/g)) {
    const name = match[1];
    if (name) names.add(name);
  }
  return names;
}

/**
 * Los nombres de atributo que aparecen en una plantilla.
 *
 * Se cuentan los que van dentro de una etiqueta (`<div miAttr="x">`)
 * y los que van en forma de binding (`<div [miAttr]="x">`).
 */
function attributesOf(template: string): ReadonlySet<string> {
  const names = new Set<string>();
  for (const match of template.matchAll(/<[a-zA-Z][^<>]*>/g)) {
    const tag = match[0];
    for (const attribute of tag.matchAll(/[\s[(]([a-zA-Z_][\w-]*)(?=[\s=/>\])])/g)) {
      const name = attribute[1];
      if (name) names.add(name);
    }
  }
  return names;
}

/**
 * Los nombres de clase que aparecen en los `class="..."` de una plantilla.
 */
function classesOf(template: string): ReadonlySet<string> {
  const names = new Set<string>();
  for (const match of template.matchAll(/\bclass[ \t]*=[ \t]*(?:"([^"]*)"|'([^']*)')/g)) {
    const value = match[1] ?? match[2] ?? "";
    for (const name of value.split(/\s+/)) {
      if (name.length > 0) names.add(name);
    }
  }
  return names;
}

/**
 * Lo que una plantilla usa, en las tres formas que un selector puede
 * tener.
 */
export function templateUsage(template: string): ITemplateUsage {
  return {
    tags: tagsOf(template),
    attributes: attributesOf(template),
    classes: classesOf(template),
  };
}

/**
 * Si un selector se usa en una plantilla.
 *
 * Un selector de elemento (`tanit-boton`) solo cuenta cuando aparece
 * como etiqueta: `<tanit-boton>`. Una clase de CSS con el mismo
 * nombre —`class="tanit-boton"`— **no** es un uso del componente, y
 * el repo tiene varias: el `tanit-button` huérfano se camuflaba
 * detrás de ellas.
 *
 * Un selector de elemento puede llevar atributo (`tanit-boton[full]`):
 * entonces hacen falta la etiqueta y el atributo.
 */
export function isSelectorUsed(selector: string, usage: ITemplateUsage): boolean {
  if (selector.startsWith("[")) {
    return usage.attributes.has(selector.slice(1, -1));
  }
  if (selector.startsWith(".")) {
    return usage.classes.has(selector.slice(1));
  }

  const bracket = selector.indexOf("[");
  if (bracket === -1) return usage.tags.has(selector);

  const tag = selector.slice(0, bracket);
  const attribute = selector.slice(bracket + 1, -1);
  return usage.tags.has(tag) && usage.attributes.has(attribute);
}

/**
 * Las plantillas escritas dentro de un `.ts`.
 *
 * `lint:angular-components` las prohíbe, así que hoy no hay ninguna:
 * se leen igual para que el gate no se quede corto el día que la
 * prohibición se levante.
 */
function inlineTemplatesOf(source: string): readonly string[] {
  const templates: string[] = [];
  for (const match of source.matchAll(/\btemplate[ \t]*:[ \t]*(?:`[^`]*`|"[^"]*"|'[^']*')/g)) {
    const raw = match[1] ?? "";
    templates.push(raw.slice(1, -1));
  }
  return templates;
}

/**
 * Las plantillas de la app: todos los `.html` y las que viven dentro
 * de un `.ts`.
 *
 * Los `.spec.ts` no entran: un test que monta un componente en su
 * `TestBed` no lo convierte en código de producto.
 */
async function collectTemplates(appSrc: string): Promise<Map<string, ITemplateUsage>> {
  const templates = new Map<string, ITemplateUsage>();

  for (const file of await collectFiles(appSrc, [".html"])) {
    templates.set(file, templateUsage(await readFile(file, "utf8")));
  }

  for (const file of await collectFiles(appSrc, [".ts"])) {
    if (file.endsWith(".spec.ts")) continue;
    const inline = inlineTemplatesOf(await readFile(file, "utf8"));
    if (inline.length > 0) templates.set(file, templateUsage(inline.join("\n")));
  }

  return templates;
}

/**
 * El nombre de la clase que declara un componente.
 *
 * Es lo que el código nombra cuando monta un componente sin
 * plantilla: `ngComponentOutlet` pide una clase, no una etiqueta.
 */
export function parseClassName(source: string): string | undefined {
  const match = /export\s+class\s+(\w+)/.exec(source);
  return match?.[1];
}

/**
 * Los componentes de la app, con sus selectores y sus plantillas propias.
 */
async function collectComponents(appSrc: string): Promise<IComponent[]> {
  const components: IComponent[] = [];

  for (const file of await collectFiles(appSrc, [".component.ts"])) {
    const source = await readFile(file, "utf8");
    const selectors = parseSelectors(source);
    if (selectors.length === 0) continue;

    const ownTemplates = new Set<string>([file]);
    const templateUrl = /^[ \t]*templateUrl[ \t]*:[ \t]*"([^"]+)"/m.exec(source);
    if (templateUrl) ownTemplates.add(join(dirname(file), templateUrl[1] ?? ""));

    components.push({ file, selectors, className: parseClassName(source), ownTemplates });
  }

  return components;
}

/**
 * Los componentes que el código de la app importa por su clase.
 *
 * Una plantilla no es la única forma de usar un componente: el shell
 * monta las secciones de la navegación con `ngComponentOutlet`, y el
 * módulo que las registra las importa por su clase. Un componente así
 * está vivo, y el gate tiene que verlo.
 *
 * El uso se resuelve por el **fichero** importado, no por el nombre
 * de la clase: dos componentes distintos pueden llamarse igual, y el
 * que se importa es el que cuenta.
 *
 * El propio `.ts` del componente no cuenta —un componente no se usa a
 * sí mismo— y los `.spec.ts` tampoco: un test que monta un
 * componente en su `TestBed` no lo convierte en código de producto.
 */
async function collectCodeUsages(
  appSrc: string,
  components: readonly IComponent[],
): Promise<ReadonlySet<string>> {
  const alive = new Set<string>();
  const byFile = new Map<string, IComponent>();
  for (const component of components) byFile.set(component.file, component);
  if (byFile.size === 0) return alive;

  for (const file of await collectFiles(appSrc, [".ts"])) {
    if (file.endsWith(".spec.ts")) continue;
    const source = await readFile(file, "utf8");
    // `import { X } from "./x.component"`: sólo las importaciones con
    // nombre. Un `import type` no monta nada.
    for (const match of source.matchAll(/import\s+\{([^}]*)\}\s*from\s*["']([^"']+)["']/g)) {
      const specifier = match[2] ?? "";
      if (!specifier.startsWith(".")) continue;
      const target = `${resolve(dirname(file), specifier.replace(/\.js$/, ""))}.ts`;
      const component = byFile.get(target);
      if (component === undefined || component.file === file) continue;
      const imported = (match[1] ?? "")
        .split(",")
        .map((name) => name.trim().split(/\s+as\s+/)[0]?.trim() ?? "")
        .filter((name) => name.length > 0);
      if (component.className !== undefined && imported.includes(component.className)) {
        alive.add(component.file);
      }
    }
  }

  return alive;
}

/**
 * La ruta de un fichero como se muestra en el informe: relativa a la
 * raíz del repo cuando el fichero está dentro, absoluta cuando no.
 */
function displayPath(file: string): string {
  const relativePath = relative(REPO_ROOT, file).replaceAll("\\", "/");
  return relativePath.startsWith("..") ? file : relativePath;
}

/**
 * Los componentes que ninguna plantilla usa.
 *
 * Un componente está vivo si **alguna** plantilla que no es la suya
 * usa **alguno** de sus selectores. La clave es el fichero y la
 * búsqueda es por selector: dos componentes pueden llamarse igual sin
 * ser el mismo, y una plantilla solo puede nombrar un selector.
 */
export async function findDeadComponents(appSrc: string): Promise<IDeadComponent[]> {
  return [...(await scan(appSrc)).dead];
}

/**
 * Recorre el árbol de la app y devuelve el total de componentes y los
 * que no usa nadie.
 */
async function scan(appSrc: string): Promise<IScan> {
  const components = await collectComponents(appSrc);
  const templates = await collectTemplates(appSrc);
  const usedByCode = await collectCodeUsages(appSrc, components);
  const dead: IDeadComponent[] = [];

  for (const component of components) {
    const used = [...templates].some(
      ([file, usage]) =>
        !component.ownTemplates.has(file) &&
        component.selectors.some((selector) => isSelectorUsed(selector, usage)),
    );
    if (used) continue;
    if (usedByCode.has(component.file)) continue;

    dead.push({
      file: displayPath(component.file),
      selector: component.selectors.join(", "),
    });
  }

  return { total: components.length, dead };
}

async function main(): Promise<number> {
  const dirArgument = process.argv.find((argument) => argument.startsWith("--dir="));
  const appSrc = dirArgument
    ? resolve(REPO_ROOT, dirArgument.slice("--dir=".length))
    : APP_SRC;

  const { total, dead } = await scan(appSrc);

  if (dead.length > 0) {
    console.error(
      `lint:dead-components — ${dead.length} componente(s) sin uso en la app Angular:\n`,
    );
    for (const component of dead) {
      console.error(`  ✗ ${component.file}`);
      console.error(`      selector \`${component.selector}\` — ninguna plantilla lo usa`);
    }
    console.error(
      "\n  Un componente que ninguna plantilla usa es código muerto: se\n" +
        "  compila, se prueba y no se ve nunca. Bórralo, o úsalo en una\n" +
        "  plantilla.\n" +
        "\n  Ojo con las clases de CSS: `class=\"tanit-boton\"` no es un uso\n" +
        "  del componente `tanit-boton`. El gate solo cuenta las etiquetas.",
    );
    return 1;
  }

  console.log(
    `lint:dead-components — ${total} componente(s) en la app Angular, todos en uso`,
  );
  return 0;
}

if (import.meta.main) {
  process.exit(await main());
}
