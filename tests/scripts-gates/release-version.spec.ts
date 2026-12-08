/**
 * La versión de la release: las cuatro copias, el canal y las notas.
 *
 * ## Por qué hace falta
 *
 * La versión del producto vive en cuatro sitios que no comparten
 * código: el `package.json` que se publica, la constante que imprime
 * `apisrc --version`, el manifiesto de Tauri que da nombre al
 * instalador y el `Cargo.toml` del sidecar que viaja dentro de la app.
 *
 * Son cuatro copias de un mismo hecho, y si una se queda atrás el
 * producto miente en cuatro formatos: el paquete dice una cosa, el
 * binario otra, el instalador otra y el sidecar otra.
 *
 * Y hay una quinta cosa que también se puede quedar atrás: **las
 * notas**. El workflow que corta la release saca las notas del
 * CHANGELOG y **para** si no encuentra la sección de esa versión. Una
 * release sin notas es una release que dice "no hay nada", y eso es un
 * error de proceso que tiene que aparecer antes del tag, no después.
 *
 * ## Qué comprueba
 *
 *   1. Las cuatro copias dicen lo mismo.
 *   2. La versión es semver y el canal que le corresponde es el que
 *      dice el gate —que es el que usa el workflow.
 *   3. El CHANGELOG tiene una sección para esa versión, y el extractor
 *      la encuentra.
 */
import { describe, expect, test } from "vitest";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { REPO_ROOT } from "../../scripts/helpers/root.helper.js";
import { sectionFor } from "../../scripts/helpers/release-notes.helper.js";
import { channelOf, isSemver } from "../../scripts/helpers/release-channel.helper.js";
import { CLI_VERSION } from "../../packages/contracts/constants/cli/cli-version.constant.js";

/** Lee la versión de un `package.json`. */
async function readVersion(path: string): Promise<string | undefined> {
  const raw = await readFile(join(REPO_ROOT, path), "utf8");
  const parsed = JSON.parse(raw) as { version?: string };
  return parsed.version;
}

/** Lee la versión del manifiesto de Rust. */
async function readCargoVersion(): Promise<string | undefined> {
  const raw = await readFile(join(REPO_ROOT, "packages/desktop/Cargo.toml"), "utf8");
  const match = /^version\s*=\s*"([^"]+)"/m.exec(raw);
  return match?.[1];
}

/** El CHANGELOG entero. */
async function readChangelog(): Promise<string> {
  return readFile(join(REPO_ROOT, "CHANGELOG.md"), "utf8");
}

describe("la versión de la release", () => {
  test("las cuatro copias dicen lo mismo", async () => {
    const delPaquete = await readVersion("package.json");
    const deTauri = await readVersion("packages/desktop/tauri.conf.json");
    const delCargo = await readCargoVersion();

    expect(delPaquete).toBe(CLI_VERSION);
    expect(deTauri).toBe(CLI_VERSION);
    expect(delCargo).toBe(CLI_VERSION);
  });

  test("la versión es semver y su canal es el que dice el gate", () => {
    expect(isSemver(CLI_VERSION)).toBe(true);
    // El workflow que corta la release usa este mismo canal para
    // marcar la release, así que el test y el workflow no pueden
    // discrepar: leen los dos de la misma fuente.
    expect(channelOf(CLI_VERSION)).toBe("beta");
  });

  test("el changelog tiene una sección para esta versión y el extractor la encuentra", async () => {
    const changelog = await readChangelog();
    const seccion = sectionFor(changelog, CLI_VERSION);

    expect(seccion).not.toBeNull();
    expect(seccion).toContain(`## ${CLI_VERSION}`);
    // Las notas no son una línea vacía: son la sección entera.
    expect((seccion ?? "").length).toBeGreaterThan(200);
  });

  test("una versión sin sección en el changelog no encuentra notas", async () => {
    const changelog = await readChangelog();
    expect(sectionFor(changelog, "9.9.9-no-existe")).toBeNull();
  });
});
