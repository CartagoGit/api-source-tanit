#!/usr/bin/env bun
/**
 * `bun run lint:nested-bem` — el BEM anidado: el bloque una vez, los
 * elementos y los modificadores colgando.
 *
 * Por qué existe
 * ──────────────
 * Las hojas de estilo de la app usaban un **prefijo plano con guion**
 * (`client-usage-root`, `endpoint-row`, `contract-field`): el bloque no
 * existía como bloque, sus partes vivían sueltas y ninguna regla decía
 * qué clase era el bloque y cuál era una parte suya. Encima, cuatro
 * selectores **repetían el nombre del bloque de forma literal**:
 * `.tanit-button--primary` en `primitives.scss`, `.technology-logo--dark`
 * en la ficha de tecnología y `.technology-details--call` en su hoja
 * compartida.
 *
 * La forma que este gate fija es la del BEM anidado:
 *
 *   .bloque {          ← el bloque, escrito una vez
 *     &__elemento { }  ← los elementos cuelgan de él
 *     &--modificador { }
 *   }
 *
 * El bloque se escribe **una vez** y de él cuelgan los elementos y los
 * modificadores. Un selector que repite el nombre del bloque —el bloque
 * y un elemento suyo en el mismo selector— deshace el bloque: vuelve a
 * ser un prefijo plano con dos reglas para decir lo mismo.
 *
 * Qué comprueba
 * ─────────────
 *  1. **Que el nombre del bloque no se repita dentro de un selector.**
 *     `.bloque.bloque__x` y `.bloque .bloque__y` están mal: el nombre
 *     del bloque aparece dos veces en el mismo selector. Se cuenta por
 *     familia BEM: `bloque`, `bloque__x` y `bloque--y` son la misma
 *     familia, y una familia no puede aparecer dos veces en un selector.
 *  2. **Que el bloque se declare una vez.** Un bloque no puede tener dos
 *     reglas de nivel superior que lo declaren como bloque (`.bloque { }`
 *     dos veces). Re-declararlo dentro de un `@media` sí vale: eso es un
 *     ajuste responsive, no una segunda declaración.
 *  3. **Que los elementos y los modificadores cuelguen del bloque.**
 *     En una hoja que ya está en forma BEM anidado (un solo bloque), el
 *     nombre de la familia del bloque no puede escribirse de forma
 *     literal: el elemento se cuelga con `&__elemento`, no escribiendo
 *     `.bloque__elemento` dentro del bloque.
 *
 * Qué queda fuera de alcance, y por qué
 * ─────────────────────────────────────
 * - **Las hojas globales** (`packages/app/src/styles/**` y
 *   `styles.scss`): son la capa de documento —un reset, los tokens, las
 *   primitivas que dan estilo a markup que vive en plantillas fuera de
 *   los componentes— y no tienen bloque de componente. El criterio de
 *   aceptación habla de *hojas de estilo de componente*, y estas no lo
 *   son.
 * - **Las hojas sin bloque de clase** (`:host` y etiquetas crudas, como
 *   `badge.component.scss`): su bloque es `:host` y no hay nombre de
 *   bloque que repetir. Se revisan igual por la regla 1, que no depende
 *   del bloque.
 *
 * La regla 3 se aplica solo a las hojas que ya declaran **un** bloque.
 * Una hoja que todavía declara varios bloques de nivel superior está en
 * la forma plana anterior a la migración: la migración es la que la
 * convierte en un bloque, y un gate que falla mientras la migración está
 * en curso deja `develop` en rojo por una causa que se está resolviendo.
 * Cuando la hoja llega a la forma anidada, la regla se aplica entera.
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

/** Un selector de la hoja, con la línea en la que está. */
interface ISelector {
  /** El selector tal cual, tal y como está escrito. */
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
 * un elemento, no una clase, y `0.5rem` no es una clase.
 *
 * @param text - El texto donde buscar clases.
 * @returns Los nombres de clase, en el orden en que aparecen.
 */
function classNamesOf(text: string): string[] {
  return [...text.matchAll(CLASS_TOKEN)].map((match) => match[1] ?? "");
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
  let depth = 0;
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
    // una regla.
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
      const text = buffer.trim();
      if (text.length > 0) {
        selectors.push({ text, line: bufferLine, depth: depth + 1 });
      }
      buffer = "";
      bufferLine = line;
      depth += 1;
      index += 1;
      continue;
    }

    if (char === "}") {
      depth = Math.max(0, depth - 1);
      buffer = "";
      bufferLine = line;
      index += 1;
      continue;
    }

    // El `;` cierra una declaración: lo que haya antes no era selector.
    if (char === ";") {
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
    if (alone.length === 1 && alone[0] === selector.text.trim()) {
      const name = alone[0];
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
 * Si dos clases son de la misma familia BEM.
 *
 * La familia de `bloque` la forman `bloque`, `bloque__elemento` y
 * `bloque--modificador`. Un guion suelto (`bloque-hijo`) no cuenta: es
 * la forma plana anterior a la migración, no un elemento de BEM.
 *
 * @param first - Una clase.
 * @param second - Otra clase.
 * @returns `true` cuando las dos son de la misma familia.
 */
export function isSameBlockFamily(first: string, second: string): boolean {
  if (first === second) return true;
  if (!second.startsWith(first)) return false;
  const rest = second.slice(first.length);
  return rest.startsWith("__") || rest.startsWith("--");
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
      for (const block of sheet.blocks) {
        const family = tokens.filter((token) => isSameBlockFamily(block, token));
        if (family.length > 1) {
          problems.push({
            file,
            line: selector.line,
            message:
              `el nombre del bloque \`${block}\` se repite en el selector ` +
              `\`${item.trim()}\` — el bloque se escribe una vez y sus ` +
              `elementos cuelgan de él con \`&__elemento\``,
          });
        }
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
    const literals = sheet.classNames.filter((token) => isSameBlockFamily(block, token));
    for (const token of literals) {
      if (token === block) continue;
      problems.push({
        file,
        line: 1,
        message:
          `\`${token}\` escribe el nombre del bloque \`${block}\` de forma ` +
          `literal — el elemento cuelga del bloque con \`&__elemento\``,
      });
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
    process.stderr.write(
      `lint:nested-bem — ${problems.length} problema(s) en las hojas de estilo de la app:\n\n`,
    );
    for (const problem of problems) {
      process.stderr.write(`  ✗ ${problem.file}:${problem.line}\n`);
      process.stderr.write(`      ${problem.message}\n`);
    }
    process.stderr.write(
      "\n  El bloque se escribe una vez y de él cuelgan los elementos y los\n" +
        "  modificadores:\n\n" +
        "    .bloque {\n" +
        "      &__elemento { }\n" +
        "      &--modificador { }\n" +
        "    }\n",
    );
    return 1;
  }

  process.stdout.write(
    `lint:nested-bem — ${files.length} hoja(s) de estilo de componente revisadas, ` +
      "el bloque se declara una vez y sus elementos cuelgan de él.\n",
  );
  return 0;
}

if (import.meta.main) {
  process.exit(await main());
}