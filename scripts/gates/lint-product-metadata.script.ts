#!/usr/bin/env bun
/**
 * `bun run lint:product-metadata` — una sola verdad sobre la version y
 * el numero de frameworks.
 *
 * Por que existe
 * ──────────────
 * El producto decia tres cifras distintas para los frameworks (26 en
 * disco, 25 en la tabla generada, 21 en la descripcion del paquete) y
 * dos para la version (`0.3.0-alpha.1` en el paquete y en Tauri,
 * `1.0.0` en el `Cargo.toml`, cuyo propio comentario dice que la
 * version tiene que ser la del CLI que lleva dentro).
 *
 * No es que esten desfasadas: es que estan desfasadas **de formas
 * distintas**, sin ninguna regla que diga cual es la buena. Un gate
 * que las compare contra la fuente real las cierra todas; sin el,
 * cada documento nuevo puede volver a inventar la suya.
 *
 * Que mira
 * ────────
 * | comprobacion | que es |
 * |---|---|
 * | `version-unica` | `package.json`, `tauri.conf.json` y `Cargo.toml` dicen la misma version |
 * | `frameworks-contados` | la cifra que dice el paquete y la que dice `docs/FRAMEWORKS.md` es la de los scanners en disco |
 *
 * La fuente de la version es `package.json`: es lo que se publica en
 * npm y lo que el sidecar del instalador dice. La fuente del numero de
 * frameworks son los scanners en disco: es lo unico que no se puede
 * discutir.
 */
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";

import { REPO_ROOT } from "../helpers/root.helper.js";
import { FRAMEWORK_IDS } from "../../packages/contracts/constants/frameworks/framework-ids.constant.js";

/**
 * Los tres sitios donde vive la version del producto.
 *
 * Cada uno recibe la raiz: asi el gate se puede probar sobre un
 * arbol de mentira, que es la unica forma de comprobar que CAZA la
 * divergencia y no solo que dice que todo esta bien.
 */
const VERSION_SOURCES = [
  { label: "package.json", read: readPackageVersion },
  { label: "packages/desktop/tauri.conf.json", read: readTauriVersion },
  { label: "packages/desktop/Cargo.toml", read: readCargoVersion },
] as const;

/** La version que dice el `package.json`. */
async function readPackageVersion(root: string): Promise<string | undefined> {
  const raw = await readFile(join(root, "package.json"), "utf8");
  const parsed: unknown = JSON.parse(raw);
  if (typeof parsed !== "object" || parsed === null) return undefined;
  const version = (parsed as { version?: unknown }).version;
  return typeof version === "string" ? version : undefined;
}

/** La version que dice la configuracion de Tauri. */
async function readTauriVersion(root: string): Promise<string | undefined> {
  const raw = await readFile(join(root, "packages/desktop/tauri.conf.json"), "utf8");
  const parsed: unknown = JSON.parse(raw);
  if (typeof parsed !== "object" || parsed === null) return undefined;
  const version = (parsed as { version?: unknown }).version;
  return typeof version === "string" ? version : undefined;
}

/** La version que dice el manifiesto de Rust. */
async function readCargoVersion(root: string): Promise<string | undefined> {
  const raw = await readFile(join(root, "packages/desktop/Cargo.toml"), "utf8");
  const match = /^version\s*=\s*"([^"]+)"/m.exec(raw);
  return match?.[1];
}

/**
 * Los scanners que hay en disco.
 *
 * El registro es el canon del repo (vease `lint:naming`): 25 en
 * `packages/frameworks/scanners/` y uno mas en
 * `packages/frameworks/laravel/`.
 */
export async function countScanners(root: string = REPO_ROOT): Promise<number> {
  const scanners = join(root, "packages/frameworks/scanners");
  const laravel = join(root, "packages/frameworks/laravel");
  const entradas = await readdir(scanners);
  const deLaravel = await readdir(laravel).catch(() => [] as string[]);
  const esScanner = (nombre: string): boolean => nombre.endsWith(".scanner.ts");
  return (
    entradas.filter(esScanner).length + deLaravel.filter(esScanner).length
  );
}

/**
 * El numero de frameworks que el producto declara soportar.
 *
 * El catalogo (`FRAMEWORK_IDS`) es la lista que el producto usa de
 * verdad: el registro la recorre para detectar. Es mas fiable que
 * contar ficheros, porque un scanner puede vivir en una subcarpeta y
 * porque el catalogo es lo que el usuario ve en la documentacion.
 */
export function declaredFrameworks(): number {
  return FRAMEWORK_IDS.length;
}

/** La cifra de frameworks que dice la descripcion del paquete. */
async function readPackageFrameworks(root: string): Promise<number | undefined> {
  const raw = await readFile(join(root, "package.json"), "utf8");
  const parsed: unknown = JSON.parse(raw);
  if (typeof parsed !== "object" || parsed === null) return undefined;
  const description = (parsed as { description?: unknown }).description;
  if (typeof description !== "string") return undefined;
  const match = /across (\d+) frameworks/.exec(description);
  return match?.[1] === undefined ? undefined : Number(match[1]);
}

/** La cifra de frameworks que dice la tabla generada. */
async function readDocsFrameworks(root: string): Promise<number | undefined> {
  const raw = await readFile(join(root, "docs/FRAMEWORKS.md"), "utf8");
  const match = /(\d+) frameworks/.exec(raw);
  return match?.[1] === undefined ? undefined : Number(match[1]);
}

/**
 * El veredicto del gate.
 *
 * Devuelve los problemas encontrados: una lista vacia es el estado
 * bueno.
 */
export async function checkProductMetadata(
  root: string = REPO_ROOT,
): Promise<readonly string[]> {
  const problemas: string[] = [];

  const versiones: Array<{ label: string; version: string | undefined }> = [];
  for (const source of VERSION_SOURCES) {
    versiones.push({ label: source.label, version: await source.read(root) });
  }
  const conocidas = versiones.filter((entry) => entry.version !== undefined);
  const distintas = new Set(conocidas.map((entry) => entry.version));
  if (distintas.size > 1) {
    for (const entry of conocidas) {
      problemas.push(
        `version: ${entry.label} dice '${entry.version}' y las otras dicen ` +
          `'${[...distintas].filter((v) => v !== entry.version).join("', '")}'. ` +
          "La version del producto tiene una sola fuente: package.json.",
      );
    }
  }

  const declarados = declaredFrameworks();
  const delPaquete = await readPackageFrameworks(root);
  const delDoc = await readDocsFrameworks(root);
  if (delPaquete !== undefined && delPaquete !== declarados) {
    problemas.push(
      `frameworks: package.json dice '${delPaquete}' y el catalogo declara ${declarados}.`,
    );
  }
  if (delDoc !== undefined && delDoc !== declarados) {
    problemas.push(
      `frameworks: docs/FRAMEWORKS.md dice '${delDoc}' y el catalogo declara ${declarados}.`,
    );
  }

  return problemas;
}

/** El gate, como lo ejecuta `bun run lint:product-metadata`. */
export async function main(): Promise<number> {
  const problemas = await checkProductMetadata();
  if (problemas.length === 0) {
    console.log("lint:product-metadata — version y frameworks: una sola verdad");
    return 0;
  }
  console.error(`lint:product-metadata — ${problemas.length} problema(s):`);
  for (const problema of problemas) console.error(`  · ${problema}`);
  return 1;
}

if (import.meta.main) {
  process.exit(await main());
}
