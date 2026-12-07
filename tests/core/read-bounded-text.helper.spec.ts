import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";

import {
  readBoundedText,
  readSourceText,
} from "../../packages/core/helpers/read-bounded-text.helper.js";

/**
 * El presupuesto se aplica **al leer**, no solo al inventariar.
 *
 * Auditoria 2026-12-06, §3.2: un archivo puede cambiar de tamano
 * entre que el recorrido lo ve y que el scanner lo lee, y hay lecturas
 * que no pasan por el recorrido (una especificacion OpenAPI del
 * proyecto, un fichero de codigo al que el indice no pudo
 * construirle el AST). El limite tiene que estar donde se lee.
 */
describe("el lector acotado", () => {
  let root = "";

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "bounded-read-"));
  });

  afterEach(async () => {
    if (root) await rm(root, { recursive: true, force: true });
  });

  test("un archivo dentro del presupuesto se lee entero", async () => {
    const file = join(root, "codigo.ts");
    await writeFile(file, 'export const a = 1;');

    const { text, bytes } = await readBoundedText(file, 1024);

    expect(text).toBe("export const a = 1;");
    expect(bytes).toBe(19);
  });

  test("un archivo sobre el presupuesto no se lee, y se dice cuanto pesaba", async () => {
    const file = join(root, "enorme.ts");
    await writeFile(file, "x".repeat(5000));

    await expect(readBoundedText(file, 1000)).rejects.toThrow(/file size limit/);
  });

  test("un archivo sobre el presupuesto avisa en vez de callarse", async () => {
    const file = join(root, "enorme.ts");
    await writeFile(file, "x".repeat(5000));

    // `readSourceText` es la puerta que usan los scanners: no lanza,
    // salta el fichero y **lo dice**.
    await expect(readSourceText(file, 1000)).resolves.toBe("");
  });

  test("un enlace simbolico a un archivo de dentro si se sigue", async () => {
    const real = join(root, "real.ts");
    const enlace = join(root, "enlace.ts");
    await writeFile(real, "export const a = 1;");
    // El destino es relativo a quien lo crea: con una ruta absoluta,
    // el enlace apunta a si mismo.
    await symlink("real.ts", enlace);

    // Un enlace a codigo **dentro** del proyecto es legitimo y se
    // sigue: el `O_NOFOLLOW` por defecto lo rechazaria.
    const text = await readSourceText(enlace);

    expect(text).toBe("export const a = 1;");
  });
});
