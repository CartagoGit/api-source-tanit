#!/usr/bin/env bun
/**
 * `bun run lint:nested-bem` — el BEM anidado: el bloque una vez, los
 * elementos y los modificadores colgando de él.
 *
 * Por qué existe
 * ──────────────
 * Las hojas de estilo de la app usaban un **prefijo plano con guion**
 * (`client-usage-root`, `endpoint-row`, `contract-field`): el bloque no
 * existía como bloque, sus partes vivían sueltas y ninguna regla decía
 * qué clase era el bloque y cuál era una parte suya. Encima, cuatro
 * selectores **repetían el nombre del bloque de forma literal**
 * (`.tanit-button--primary`, `.technology-logo--dark`,
 * `.technology-details--call`), y el nombre del bloque aparecía en
 * más de una regla, así que el bloque tampoco estaba "escrito una vez".
 *
 * La forma que este gate fija es la del BEM anidado:
 *
 *   .bloque {          ← el bloque, escrito una vez
 *     &__elemento { }  ← los elementos cuelgan de él
 *     &--modificador { }
 *   }
 *
 * Qué comprueba, y qué significa exactamente cada cosa
 * ────────────────────────────────────────────────────
 *
 * **1. El nombre del bloque no se repite dentro de un selector.**
 *
 * La *familia* de una clase es su nombre hasta el primer `__` o `--`:
 * la familia de `endpoint-detail` es `{endpoint-detail}`,
 * `{endpoint-detail__fila}` y `{endpoint-detail--compacto}`. Un selector
 * —cada parte de su lista, una por coma— no puede contener **dos**
 * clases de la misma familia. Se rechazan:
 *
 *   .endpoint-detail.endpoint-detail__fila   (el bloque y un elemento suyo)
 *   .endpoint-detail .endpoint-detail__fila   (lo mismo, como descendiente)
 *   .endpoint-detail__fila.endpoint-detail__columna
 *
 * El gate lee el **código SCSS**, no el CSS que sale después de
 * compilar. En la forma anidada el nombre del bloque no se escribe:
 * `&__fila` no lo dice, así que la forma anidada **pasa**, y lo que se
 * rechaza es un selector que escribe el nombre del bloque de forma
 * literal más de una vez. Esa es la diferencia entre el bloque y un
 * prefijo plano: el prefijo hay que repetirlo en cada parte.
 *
 * **2. El bloque se declara una vez.**
 *
 * La declaración de un bloque es una regla de nivel superior cuyo único
 * selector es el bloque (`.endpoint-detail { … }`). No puede haber dos:
 * un bloque con dos declaraciones es un bloque escrito dos veces, y la
 * segunda manda sobre la primera. Redeclararlo dentro de un `@media` sí
 * vale — eso es un ajuste responsive, no una segunda declaración.
 *
 * **3. Los elementos y los modificadores cuelgan del bloque.**
 *
 * En una hoja que declara **un** bloque, ningún otro miembro de su
 * familia puede escribirse de forma literal: el elemento se cuelga con
 * `&__elemento` y el modificador con `&--modificador`, dentro del
 * bloque. Escribir `.endpoint-detail__fila` en la hoja es repetir el
 * nombre del bloque a mano, que es justo lo que el BEM anidado evita.
 *
 * La regla se aplica solo a las hojas que ya declaran **un** bloque. Una
 * hoja que todavía declara varios bloques de nivel superior está en la
 * forma plana anterior a la migración: la migración es la que la
 * convierte en un bloque, y un gate que exige lo que la migración está
 * haciendo deja `develop` en rojo por una causa que se está resolviendo.
 *
 * **4. Ninguna regla declara dos veces la misma propiedad.**
 *
 * La segunda declaración gana y la primera es código muerto: nadie la ve
 * y nadie la puede borrar sin quejarse de que "se ha perdido el estilo".
 * Una hoja reescrita a mano deja este rastro —`fill: #181717` seguido
 * de `fill: var(--github-mark-ink, …)`— y ese rastro no se ve en la
 * pantalla: se ve en el código.
 *
 * Qué queda fuera de alcance, y por qué
 * ─────────────────────────────────────
 * - **Las hojas globales** (`packages/app/src/styles/**` y
 *   `styles.scss`): son la capa de documento —el reset, los tokens, las
 *   primitivas que dan estilo a markup que vive en plantillas fuera de
 *   los componentes— y no tienen bloque de componente. El criterio de
 *   aceptación habla de *hojas de estilo de componente*, y estas no lo
 *   son.
 * - **Las hojas cuyo bloque es `:host`** (`badge.component.scss`): su
 *   bloque es el host y no hay nombre de bloque que repetir. Se revisan
 *   igual por las reglas 1 y 4, que no dependen del bloque.
 * - **Las etiquetas crudas** (`svg`, `path`, `span`): no son clases, y
 *   este gate mide nombres de bloque, no etiquetas.
 *
 * Uso:
 *   bun run lint:nested-bem
 *   bun run lint:nested-bem <directorio>   # revisa otro árbol de hojas
 */
import { readFile } from "node:fs/promises";
import { relative } from "node:path";

import { REPO_ROOT, fromRoot } from "../helpers/root.helper.js";
import { collectFiles } from "../helpers/walk.helper.js";

/** La app Angular: aquí viven las hojas de estilo de los componentes. */
const APP_STYLESHEETS = fromRoot("packages/app/src/app");

/** Una clase CSS: lo que va detrás de un punto. */
const CLASS_TOKEN = /\.(-?[_a-zA-Z][\w-]*)/g;

/** El separador de familia: el primer `__` o `--` de un nombre de clase. */
const FAMILY_SEPARATOR = /__|--/;

/** Un selector —o un at-rule— con la línea en la que está. */
export interface ISelector {
  /** El texto tal cual, tal y como está escrito. */
  readonly text: string;
  /** La línea donde empieza. */
  readonly line: number;
  /**
   * La profundidad a la que vive la regla.
   *
   * `1` es el nivel superior del fichero; `2` es lo que hay dentro de
   * un `@media` de nivel superior o dentro de otra regla.
   */
  readonly depth: number;
  /** Las declaraciones que cuelgan directamente de esta regla. */
  readonly declarations: readonly IDeclaration[];
}

/** Una declaración: la propiedad y la línea en la que está. */
export interface IDeclaration {
  /** El nombre de la propiedad, sin los dos puntos. */
  readonly property: string;
  /** La línea donde está. */
  readonly line: number;
}

/** Lo que el gate sabe de una hoja de estilo. */
export interface IStylesheet {
  /** Todos los selectores de la hoja, con su profundidad. */
  readonly selectors: readonly ISelector[];
  /** Los bloques: las clases declaradas en el nivel superior. */
  readonly blocks: readonly string[];
  /** Cuántas reglas de nivel superior declaran cada bloque "como bloque". */
  readonly blockDeclarations: ReadonlyMap<string, number>;
  /** Todos los nombres de clase escritos en los selectores de la hoja. */
  readonly classNames: readonly string[];
}

/** Un problema encontrado, con dónde está. */
export interface INestedBemProblem {
  /** La hoja donde está, relativa a la raíz del repo. */
  readonly file: string;
  /** La línea donde está. */
  readonly line: number;
  /** Qué está mal, en una frase. */
  readonly message: string;
}

/**
 * Los nombres de clase de un texto.
 *
 * Solo cuentan los que llevan un punto delante: `tanit-github-mark` es
 * un elemento, no una clase, y `0.5rem` no es una clase. Las cadenas se
 * ignoran: un `[data-x=".foo"]` no declara ninguna clase.
 *
 * @param text - El texto donde buscar clases.
 * @returns Los nombres de clase, en el orden en que aparecen.
 */
export function classNamesOf(text: string): string[] {
  const clean = text.replace(/"[^"]*"|'[^']*'/g, "");
  return [...clean.matchAll(CLASS_TOKEN)].map((match) => match[1] ?? "");
}

/**
 * La familia BEM de un nombre de clase.
 *
 * La familia de `endpoint-detail` es `endpoint-detail`; la de
 * `endpoint-detail__fila` y la de `endpoint-detail--compacto` también.
 * Un guion suelto (`endpoint-detail-fila`) **no** es separador de
 * familia: esa es la forma plana anterior a la migración, no un
 * elemento de BEM.
 *
 * @param className - El nombre de la clase.
 * @returns El nombre de su familia.
 */
export function familyOf(className: string): string {
  return className.split(FAMILY_SEPARATOR)[0] ?? className;
}

/**
 * Si dos clases son de la misma familia.
 *
 * @param first - Una clase.
 * @param second - Otra clase.
 * @returns `true` cuando las dos son de la misma familia.
 */
export function isSameBlockFamily(first: string, second: string): boolean {
  return familyOf(first) === familyOf(second);
}

/**
 * Lee la hoja y devuelve sus selectores, sus bloques y sus clases.
 *
 * El recorrido es a mano porque el SCSS anidado no es CSS plano: un
 * `{` abre una regla y un `}` la cierra, y lo que importa es a qué
 * profundidad se abre. Los comentarios y las cadenas se saltan enteros
 * para que un `{` dentro de un comentario no cuele como regla.
 *
 * @param source - El contenido de la hoja.
 * @returns Los selectores, los bloques y las clases de la hoja.
 */
export function parseStylesheet(source: string): IStylesheet {
  const selectors: ISelector[] = [];
  const stack: { text: string; line: number; declarations: IDeclaration[] }[] = [];

  let buffer = "";
  let bufferLine = 1;
  let line = 1;
  let index = 0;

  while (index < source.length) {
    const char = source[index] ?? "";
    const next = source[index + 1] ?? "";

    // Un comentario de bloque: se salta entero, contando sus líneas.
    if (char === "/" && next === "*") {
      const end = source.indexOf("*/", index + 2);
      const stop = end === -1 ? source.length : end + 2;
      for (let i = index; i < stop; i++) {
        if (source[i] === "\n") line += 1;
      }
      index = stop;
      continue;
    }

    // Un comentario de línea: se salta hasta el fin de la línea.
    if (char === "/" && next === "/") {
      const end = source.indexOf("\n", index);
      index = end === -1 ? source.length : end;
      continue;
    }

    // Una cadena: se salta entera. Un `{` dentro de un `content` no es
    // una regla, y un `;` dentro de un `url(...)` no es una declaración.
    if (char === '"' || char === "'") {
      const end = source.indexOf(char, index + 1);
      const stop = end === -1 ? source.length : end + 1;
      for (let i = index; i < stop; i++) {
        if (source[i] === "\n") line += 1;
      }
      buffer += source.slice(index, stop);
      index = stop;
      continue;
    }

    if (char === "{") {
      stack.push({ text: buffer.trim(), line: bufferLine, declarations: [] });
      buffer = "";
      bufferLine = line;
      index += 1;
      continue;
    }

    if (char === "}") {
      const rule = stack.pop();
      if (rule) {
        selectors.push({
          text: rule.text,
          line: rule.line,
          depth: stack.length + 1,
          declarations: rule.declarations,
        });
      }
      buffer = "";
      bufferLine = line;
      index += 1;
      continue;
    }

    // El `;` cierra una declaración: lo que haya antes no era selector.
    if (char === ";") {
      const property = buffer.split(":")[0]?.trim() ?? "";
      const rule = stack[stack.length - 1];
      if (rule && /^-?[a-zA-Z][\w-]*$/.test(property)) {
        rule.declarations.push({ property, line: bufferLine });
      }
      buffer = "";
      bufferLine = line;
      index += 1;
      continue;
    }

    if (char === "\n") {
      line += 1;
      bufferLine = line;
    }
    buffer += char;
    index += 1;
  }

  const topLevel = selectors.filter((selector) => selector.depth === 1);
  const blocks = new Set<string>();
  const blockDeclarations = new Map<string, number>();

  for (const selector of topLevel) {
    for (const item of selector.text.split(",")) {
      for (const token of classNamesOf(item)) blocks.add(token);
    }
    // Una regla que declara el bloque "como bloque": su selector es
    // exactamente el bloque, sin lista ni descendientes.
    const alone = classNamesOf(selector.text);
    if (alone.length === 1 && selector.text.trim() === `.${alone[0] ?? ""}`) {
      const name = alone[0] ?? "";
      blockDeclarations.set(name, (blockDeclarations.get(name) ?? 0) + 1);
    }
  }

  const classNames = new Set<string>();
  for (const selector of selectors) {
    for (const token of classNamesOf(selector.text)) classNames.add(token);
  }

  return {
    selectors,
    blocks: [...blocks],
    blockDeclarations,
    classNames: [...classNames],
  };
}

/**
 * Revisa una hoja y devuelve los problemas que encuentra.
 *
 * @param source - El contenido de la hoja.
 * @param file - La hoja, para el informe.
 * @returns Los problemas, en el orden en que se encuentran.
 */
export function findNestedBemProblems(source: string, file: string): INestedBemProblem[] {
  const problems: INestedBemProblem[] = [];
  const sheet = parseStylesheet(source);

  // 1. El nombre del bloque no se repite dentro de un selector.
  for (const selector of sheet.selectors) {
    for (const item of selector.text.split(",")) {
      const tokens = classNamesOf(item);
      const families = new Map<string, string>();
      for (const token of tokens) {
        const family = familyOf(token);
        const seen = families.get(family);
        if (seen !== undefined) {
          problems.push({
            file,
            line: selector.line,
            message:
              `el nombre del bloque \`${family}\` se repite en el selector ` +
              `\`${item.trim()}\` (\`${seen}\` y \`${token}\`) — el bloque se ` +
              `escribe una vez y sus elementos cuelgan de él con \`&__elemento\``,
          });
          continue;
        }
        families.set(family, token);
      }
    }
  }

  // 2. El bloque se declara una vez.
  for (const [block, count] of sheet.blockDeclarations) {
    if (count > 1) {
      problems.push({
        file,
        line: 1,
        message:
          `el bloque \`${block}\` se declara ${count} veces como bloque — ` +
          `se declara una vez y de él cuelgan los elementos`,
      });
    }
  }

  // 3. Los elementos y los modificadores cuelgan del bloque.
  //
  // Solo cuando la hoja declara un único bloque: una hoja con varios
  // bloques de nivel superior está todavía en la forma plana anterior a
  // la migración, y el gate no le exige lo que la migración va a hacer.
  if (sheet.blocks.length === 1) {
    const block = sheet.blocks[0] ?? "";
    for (const token of sheet.classNames) {
      if (token === block) continue;
      if (!isSameBlockFamily(block, token)) continue;
      problems.push({
        file,
        line: 1,
        message:
          `\`${token}\` escribe el nombre del bloque \`${block}\` de forma ` +
          `literal — el elemento cuelga del bloque con \`&__elemento\` y el ` +
          `modificador con \`&--modificador\``,
      });
    }
  }

  // 4. Ninguna regla declara dos veces la misma propiedad.
  for (const selector of sheet.selectors) {
    const seen = new Map<string, number>();
    for (const declaration of selector.declarations) {
      const previous = seen.get(declaration.property);
      if (previous !== undefined) {
        problems.push({
          file,
          line: declaration.line,
          message:
            `la propiedad \`${declaration.property}\` se declara dos veces en ` +
            `la misma regla (líneas ${previous} y ${declaration.line}) — la ` +
            `segunda anula a la primera y la primera es código muerto`,
        });
        continue;
      }
      seen.set(declaration.property, declaration.line);
    }
  }

  return problems;
}

/**
 * Las hojas de estilo de los componentes de la app.
 *
 * Son las que viven bajo `packages/app/src/app`: las de cada componente
 * (`*.component.scss`) y las compartidas que están al lado. Las globales
 * (`packages/app/src/styles/**`) quedan fuera: son la capa de documento
 * y no tienen bloque de componente.
 *
 * @param root - La carpeta a revisar. Por defecto, la de la app.
 * @returns Las rutas absolutas de las hojas, ordenadas.
 */
export async function collectComponentStylesheets(root: string = APP_STYLESHEETS): Promise<string[]> {
  return collectFiles(root, [".scss"]);
}

/**
 * La ruta de una hoja tal y como se muestra en el informe.
 *
 * @param file - La ruta absoluta de la hoja.
 * @returns La ruta relativa a la raíz del repo, o la absoluta si la
 * hoja está fuera del repo (una fixture, por ejemplo).
 */
function reportPath(file: string): string {
  const inside = relative(REPO_ROOT, file);
  return inside.startsWith("..") ? file : inside;
}

/**
 * Revisa las hojas de estilo y dice si pasan.
 *
 * @param argv - Un directorio opcional que se revisa en lugar de la app.
 * @returns `0` si no hay problemas, `1` si los hay.
 */
export async function main(argv: readonly string[] = process.argv.slice(2)): Promise<number> {
  const root = argv[0] ?? APP_STYLESHEETS;
  const files = await collectComponentStylesheets(root);
  const problems: INestedBemProblem[] = [];

  for (const file of files) {
    const source = await readFile(file, "utf8");
    problems.push(...findNestedBemProblems(source, reportPath(file)));
  }

  if (problems.length > 0) {
    console.error(
      `lint:nested-bem — ${problems.length} problema(s) en las hojas de estilo de la app:\n`,
    );
    for (const problem of problems) {
      console.error(`  ✗ ${problem.file}:${problem.line}`);
      console.error(`      ${problem.message}`);
    }
    console.error(
      "\n  El bloque se escribe una vez y de él cuelgan los elementos y los\n" +
        "  modificadores:\n\n" +
        "    .bloque {\n" +
        "      &__elemento { }\n" +
        "      &--modificador { }\n" +
        "    }\n",
    );
    return 1;
  }

  console.log(
    `lint:nested-bem — ${files.length} hoja(s) de estilo de componente revisadas, ` +
      "el bloque se declara una vez y sus elementos cuelgan de él.",
  );
  return 0;
}

if (import.meta.main) {
  process.exit(await main());
}
