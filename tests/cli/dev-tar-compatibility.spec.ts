import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { afterEach, beforeAll, beforeEach, expect, test } from "vitest";

import { REPO_ROOT } from "../../scripts/helpers/root.helper";

const appRequire = createRequire(join(REPO_ROOT, "packages/app/package.json"));
const cliRequire = createRequire(appRequire.resolve("@angular/cli/package.json"));
const pacoteRequire = createRequire(cliRequire.resolve("pacote"));
const runScriptRequire = createRequire(pacoteRequire.resolve("@npmcli/run-script"));
const nodeGyp = runScriptRequire.resolve("node-gyp/bin/node-gyp.js");
const gypRequire = createRequire(nodeGyp);
const pacote = cliRequire("pacote") as {
  extract(spec: string, destination: string, options: { cache: string }): Promise<unknown>;
};
const tar = gypRequire("tar") as {
  create(options: { cwd: string; file: string; gzip: boolean }, paths: string[]): Promise<void>;
};
const run = promisify(execFile);
let nodeVersion: string;
let architecture: string;
let header: string;
let fixture: string;
let archive: string;

beforeAll(async () => {
  const { stdout } = await run(process.execPath, ["-p", 'process.versions.node + " " + process.arch']);
  const [version, arch] = stdout.trim().split(" ");
  if (!version || !arch) throw new Error("Missing Node runtime information");
  nodeVersion = version;
  architecture = arch;
  header = "#define NODE_MAJOR_VERSION " + nodeVersion.split(".")[0] + "\n";
});

beforeEach(async () => {
  fixture = await mkdtemp(join(tmpdir(), "tanit-dev-tar-"));
  const project = join(fixture, "package");
  const headers = join(project, "include", "node");
  await mkdir(headers, { recursive: true });
  await writeFile(join(project, "package.json"), '{"name":"tanit-archive-probe","version":"1.0.0"}');
  await writeFile(join(headers, "node_version.h"), header);
  archive = join(fixture, "probe.tgz");
  await tar.create({ cwd: fixture, file: archive, gzip: true }, ["package/"]);
});

afterEach(async () => {
  await rm(fixture, { recursive: true, force: true });
});

test("the Angular CLI dependency can extract a local package", async () => {
  const output = join(fixture, "package-output");
  await pacote.extract(pathToFileURL(archive).href, output, { cache: join(fixture, "cache") });
  await expect(readFile(join(output, "include", "node", "node_version.h"), "utf8")).resolves.toBe(header);
});

test("node-gyp can install streamed headers and still rejects a bad checksum", async () => {
  const tag = "v" + nodeVersion;
  const archiveName = `node-${tag}-headers.tar.gz`;
  const bytes = await readFile(archive);
  const library = Buffer.from("fixture library");
  const libraryName = `win-${architecture}/node.lib`;
  const digest = (data: Uint8Array) => createHash("sha256").update(data).digest("hex");
  let archiveHash = digest(bytes);
  const server = createServer((request, response) => {
    switch (request.url) {
      case `/${tag}/${archiveName}`: response.end(bytes); break;
      case `/${tag}/${libraryName}`: response.end(library); break;
      case `/${tag}/SHASUMS256.txt`:
        response.end(`${archiveHash}  ${archiveName}\n${digest(library)}  ${libraryName}\n`);
        break;
      default: response.writeHead(404).end();
    }
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  try {
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing fixture server port");
    const options = { cwd: fixture, timeout: 10_000 };
    const install = (name: string) => run(process.execPath, [
      nodeGyp,
      "install",
      `--devdir=${join(fixture, name)}`,
      `--dist-url=http://127.0.0.1:${address.port}`,
      "--loglevel=error",
    ], options);

    await install("accepted");
    const installed = join(fixture, "accepted", nodeVersion, "include", "node", "node_version.h");
    await expect(readFile(installed, "utf8")).resolves.toBe(header);
    archiveHash = "0".repeat(64);
    await expect(install("rejected")).rejects.toMatchObject({ stderr: expect.stringMatching(/checksum/i) });
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}, 25_000);
