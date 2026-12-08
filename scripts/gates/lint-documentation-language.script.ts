#!/usr/bin/env bun
/**
 * `bun run lint:documentation-language` — la documentación habla inglés.
 *
 * El repositorio tenía dos idiomas a la vez: el README, el CHANGELOG y
 * los documentos de `docs/` estaban en Castellano, mientras el `--help`,
 * la salida del CLI y el paquete publicado ya hablaban inglés. Un
 * proyecto que se publica en npm y se lee desde GitHub no puede tener su
 * documentación en un idioma que el producto no habla.
 *
 * ## Lo que este gate mira
 *
 * La **prosa** de los documentos de `docs/`, del README y del CHANGELOG.
 * La prosa es lo que se lee; el resto —nombres de fichero, comandos,
 * banderas, identificadores, bloques de código— se deja intacto, porque
 * son las dos caras de un mismo contrato y traducirlos rompe los
 * enlaces.
 *
 * ## Lo que este gate NO mira
 *
 * - **El código.** Los mensajes que ve el usuario tienen su propia
 *   regla: `lint:output-language`. Los comentarios del código se
 *   traducen con el código, en su propia slice.
 * - **Las propuestas ya cerradas.** `docs/delendai/proposals/` es la
 *   historia del repositorio: lo que se escribió y se cerró en su
 *   momento es un hecho, no una prosa que se traduce. El índice es el
 *   índice de esa historia.
 *
 * ## Por qué un gate y no una revisión
 *
 * Porque la traducción se deshace. Un documento que alguien toca en un
 * commit vuelve a su idioma sin que nadie lo note, y a los seis meses el
 * repositorio tiene otra vez dos idiomas. La comprobación tiene que ser
 * automática para que valga.
 *
 * Uso:
 *   bun run lint:documentation-language
 */
import { readFile } from "node:fs/promises";
import { relative } from "node:path";

import { REPO_ROOT, fromRoot } from "../helpers/root.helper.js";
import { collectFiles } from "../helpers/walk.helper.js";

/**
 * Marcas inequívocas de español.
 *
 * Solo palabras que en inglés no existen o no significan lo mismo, y
 * que no aparecen en inglés por casualidad. Se dejan fuera las
 * ambiguas —`no`, `error`, `final`, `total`, `a`, `in`, `so`— porque un
 * gate con falsos positivos se acaba desactivando, y entonces no
 * sostiene nada.
 */
const MARCAS_ES = [
  /[¿¡]/,
  /\b(?:ñ|ñand[ao]|año[s]?)\b/i,
  /\b(?:ning[uú]n|ninguna|colecci[oó]n|colecciones)\b/i,
  /\b(?:se ha|se han|no se|se puede|se pudo|se hace|se usa)\b/i,
  /\b(?:est[aá]|est[aá]n|hay|desde|hasta|para|con|sin|del|los|las|una|unos|unas)\b/i,
  /\b(?:qu[eé]|c[oó]mo|d[oó]nde|porque|pero|tambi[eé]n|adem[aá]s)\b/i,
  /\b(?:generad[oa]s?|escrit[oa]s?|detectad[oa]s?|encontrad[oa]s?|cread[oa]s?)\b/i,
  /\b(?:carpeta|fichero|archivo|ruta|rutas|proyecto|siguiente|paso|prueba|pruebas)\b/i,
  /\b(?:vigilando|abriendo|leyendo|escribiendo|comprueba|ejecuta|pasa|mira)\b/i,
  /\b(?:interfaz|generaci[oó]n|creaci[oó]n|validaci[oó]n|configuraci[oó]n)\b/i,
  /\b(?:resumen|salida|entrada|puerto|equipo|p[aá]gina|cerrando|abortada)\b/i,
  /\b(?:documentaci[oó]n|documento|documentos|tama[ñn]o|archivos)\b/i,
  /\b(?:cuando|cu[aá]ndo|porque|adem[aá]s|tambi[eé]n|todo|todos|toda|todas)\b/i,
];

/**
 * Los documentos que el gate vigila.
 *
 * `docs/delendai/proposals/` queda fuera a prop[o]sito: las propuestas
 * cerradas son la historia del repositorio, no prosa que se traduzca.
 */
const AREA_DOCS = "docs";
const EXCLUIDOS = ["docs/delendai/proposals"] as const;
const FICHEROS_SUELTOS = ["README.md", "CHANGELOG.md"] as const;

/** Las zonas del documento donde la prosa vive. */
const PROSA = [
  // Los titulos, que son prosa —menos los que solo nombran un simbolo,
  // que son una referencia al codigo y no una frase.
  /^#{1,6}\s+(?!`)[^`\n]+$/gm,
  // El texto de los parrafos y de las listas.
  /^[ \t>*+-]+[A-Za-zÁÉÍÓÚÜÑáéíóúüñ¿¡].{10,}$/gm,
  // Las celdas de una tabla que tienen texto.
  /^\|[^|]+\|[^|]+\|.*$/gm,
];

/** Las zonas donde no se busca prosa: codigo, rutas e identificadores. */
const SIN_PROSA = [
  /```[\s\S]*?```/g, // bloques de codigo
  /`[^`\n]+`/g, // codigo en linea
  /\[[^\]]*\]\([^)]*\)/g, // enlaces
  /^\s{4,}\S.*$/gm, // bloques de indentacion (los anidamientos de las listas)
  /https?:\/\/\S+/g, // URLs
];

/**
 * Quita las zonas donde no hay prosa.
 *
 * Las mismas que `lint:output-language` deja fuera, por la misma razon:
 * el codigo es un contrato, no una frase.
 */
function sinZonasNoProsa(source: string): string {
  let out = source;
  for (const patron of SIN_PROSA) {
    out = out.replace(patron, (m) => "\n".repeat(m.split("\n").length - 1));
  }
  return out;
}

/** Las lineas de prosa de un documento, con su numero. */
function lineasDeProsa(source: string): Array<{ line: number; texto: string }> {
  const limpio = sinZonasNoProsa(source);
  const lineas = limpio.split("\n");
  const encontradas = new Map<number, string>();
  for (const patron of PROSA) {
    patron.lastIndex = 0;
    for (const match of limpio.matchAll(patron)) {
      const index = match.index ?? 0;
      const antes = limpio.slice(0, index);
      const line = antes.split("\n").length;
      if (encontradas.has(line)) continue;
      encontradas.set(line, (match[0] ?? "").trim());
    }
  }
  return [...encontradas.entries()]
    .map(([line, texto]) => ({ line, texto }))
    .sort((a, b) => a.line - b.line);
}

/** La primera marca de español que aparece en un texto, si la hay. */
function marcaDeEspanol(texto: string): string | undefined {
  for (const re of MARCAS_ES) {
    const match = re.exec(texto);
    if (match !== null) return match[0];
  }
  return undefined;
}

/** El camino relativo de un documento. */
function relativo(file: string): string {
  return relative(REPO_ROOT, file).replaceAll("\\", "/");
}

async function main(): Promise<number> {
  const problems: Array<{ file: string; line: number; marca: string }> = [];
  let revisados = 0;

  const ficheros = [
    ...(await collectFiles(fromRoot(AREA_DOCS), [".md"])),
    ...FICHEROS_SUELTOS.map((name) => fromRoot(name)),
  ];

  for (const file of ficheros) {
    const rel = relativo(file);
    if (EXCLUIDOS.some((dir) => rel.startsWith(dir.replaceAll("\\", "/")))) continue;
    revisados++;
    const source = await readFile(file, "utf8");
    for (const { line, texto } of lineasDeProsa(source)) {
      const marca = marcaDeEspanol(texto);
      if (marca === undefined) continue;
      problems.push({ file: rel, line, marca });
    }
  }

  if (problems.length > 0) {
    console.error(
      `lint:documentation-language — ${problems.length} línea(s) de prosa que no están en inglés:\n`,
    );
    for (const p of problems) {
      console.error(`  ✗ ${p.file}:${p.line}  («${p.marca}»)`);
    }
    console.error(
      "\n  La documentación habla inglés: el README, el `--help` y el paquete\n" +
        "  publicado ya lo hacen, y un proyecto que se publica en npm no puede\n" +
        "  tener su documentación en otro idioma.\n" +
        "\n  El gate no mira el código (eso tiene su propia regla,\n" +
        "  `lint:output-language`) ni las propuestas ya cerradas, que son la\n" +
        "  historia del repositorio.",
    );
    return 1;
  }

  console.log(
    `lint:documentation-language — ${revisados} documento(s) revisados, todos en inglés`,
  );
  return 0;
}

if (import.meta.main) {
  process.exit(await main());
}
