import { describe, expect, test } from "vitest";
import { spawnSync } from "node:child_process";
import { fromRoot } from "../../scripts/helpers/root.helper.js";

// Exercise the real verifier against isolated installs: a plain stable install
// (no Git) checked by version, and a Git checkout held to the pinned commit.
// No installed DelendAI or network is required.
//
// The git guard is exercised through a double on the PATH: the verifier asks
// the runtime that runs the command to install its own hooks and to report
// them, and the double answers with the report the runtime would print. The
// cases are the two that matter: every hook in place, and one hook missing.
const probe = `
import { mkdtemp, mkdir, writeFile, copyFile, rm, chmod } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const root = await mkdtemp(join(tmpdir(), 'tanit-runtime-'));
const stable = join(root, 'stable');
const runtime = join(root, 'runtime');
const project = join(root, 'project');
const verifier = join(project, 'scripts/integrations/delendai-runtime.sh');
const git = (...args) => {
 const r = Bun.spawnSync(['git', '-C', runtime, ...args], {env: {...process.env, DELENDAI_AGENT_ID: 'runtime-fixture'}});
 if (r.exitCode !== 0) throw new Error(r.stderr.toString());
 return r.stdout.toString().trim();
};
const install = async (dir, version) => {
 await mkdir(join(dir, 'packages/core'), {recursive:true});
 await writeFile(join(dir, 'packages/core/package.json'), JSON.stringify({version}));
 await mkdir(join(dir, 'packages/contracts'), {recursive:true});
 await writeFile(join(dir, 'packages/contracts/package.json'), JSON.stringify({name:'@delendai/contracts', version}));
};
const HOOKS = ['pre-commit','commit-msg','reference-transaction','pre-push'];
const report = (state) => ({
 dir: project,
 hooks: HOOKS.map((hook) => ({hook, state: hook === 'reference-transaction' ? state : 'installed'})),
});
// The double of the command: it installs the hooks and reports them.
const bin = join(root, 'bin');
await mkdir(bin, {recursive:true});
const double = [
 '#!/bin/sh',
 'if [ "$1" = "guard" ] && [ "$2" = "install" ]; then',
 '  echo "installed" >> "$DELENDAI_DOUBLE_CALLS"',
 '  exit 0',
 'fi',
 'if [ "$1" = "guard" ] && [ "$2" = "status" ]; then',
 '  cat "$DELENDAI_DOUBLE_REPORT"',
 '  exit 0',
 'fi',
 'exit 0',
].join('\\n');
await writeFile(join(bin, 'delendai'), double);
await chmod(join(bin, 'delendai'), 0o755);
const calls = join(root, 'calls');
await writeFile(calls, '');
const healthy = join(root, 'healthy.json');
await writeFile(healthy, JSON.stringify(report('installed')));
const broken = join(root, 'broken.json');
await writeFile(broken, JSON.stringify(report('absent')));
try {
 await install(runtime, '0.3.0');
 await writeFile(join(runtime, 'packages/core/index.js'), 'export {}');
 git('init', '-q'); git('config', 'user.name', 'Fixture'); git('config', 'user.email', 'fixture@example.test');
 git('add', '.'); git('commit', '-qm', 'fixture');
 const commit = git('rev-parse', 'HEAD');
 await mkdir(join(project, 'scripts/integrations'), {recursive:true});
 await copyFile(process.argv[1], verifier);
 await writeFile(join(project, 'scripts/integrations/delendai-runtime.json'), JSON.stringify({version:'0.3.0',commit}));
 // The project is a clone, so the guard has hooks to install.
 await Bun.spawnSync(['git', '-C', project, 'init', '-q']);
 const run = (dir, ...args) => {
  const r = Bun.spawnSync(['bash', verifier, ...args], {env: {...process.env, DELENDAI_RUNTIME_DIR:dir, PATH: bin + ':' + process.env.PATH, DELENDAI_DOUBLE_CALLS: calls, DELENDAI_DOUBLE_REPORT: healthy}});
  return {code:r.exitCode, out:r.stdout.toString(), error:r.stderr.toString()};
 };
 const missing = run(stable, '--verify');
 await install(stable, '0.3.0');
 const unlinked = run(stable, '--verify');
 const stableVerified = run(stable, '--link', '--verify');
 const unknown = run(stable, '--serve');
 const verified = run(runtime, '--link', '--verify');
 await writeFile(join(runtime, 'packages/core/index.js'), 'export const mutated = true');
 const dirty = run(runtime, '--verify');
 git('add', '.'); git('commit', '-qm', 'same declared version, different code');
 const moved = run(runtime, '--verify');
 await install(stable, '0.4.0');
 const mismatch = run(stable, '--verify');
 // The guard that is not in place: a hook the runtime could not install.
 await install(stable, '0.3.0');
 const brokenGuard = Bun.spawnSync(['bash', verifier, '--link', '--verify'], {env: {...process.env, DELENDAI_RUNTIME_DIR: stable, PATH: bin + ':' + process.env.PATH, DELENDAI_DOUBLE_CALLS: calls, DELENDAI_DOUBLE_REPORT: broken}});
 const guardCalls = (await Bun.file(calls).text()).trim().split('\\n').filter(Boolean).length;
 // An environment without the command has no guard to check: the CI job that
 // builds the pinned runtime does not install the CLI, and that is not a
 // broken runtime. It has bun, though: the verifier reads the pin with it.
 const bunOnly = join(root, 'bunonly');
 await mkdir(bunOnly, {recursive:true});
 await Bun.spawnSync(['ln', '-s', process.execPath, join(bunOnly, 'bun')]);
 const withoutCommand = Bun.spawnSync(['bash', verifier, '--link', '--verify'], {env: {...process.env, DELENDAI_RUNTIME_DIR: stable, PATH: bunOnly + ':/usr/bin:/bin'}});
 console.log(JSON.stringify({missing, unlinked, stableVerified, unknown, verified, dirty, moved, mismatch, commit, brokenGuard: {code: brokenGuard.exitCode, out: brokenGuard.stdout.toString(), error: brokenGuard.stderr.toString()}, guardCalls, withoutCommand: {code: withoutCommand.exitCode, out: withoutCommand.stdout.toString(), error: withoutCommand.stderr.toString()}}));
} finally { await rm(root, {recursive:true,force:true}); }
`;

describe("pinned optional DelendAI runtime", () => {
  test("verifies the install identity and plugin resolution", () => {
    const result = spawnSync("bun", ["-e", probe, fromRoot("scripts/integrations/delendai-runtime.sh")], {
      encoding: "utf8", timeout: 30000,
    });
    expect(result.status, result.stderr).toBe(0);
    const data = JSON.parse(result.stdout) as Record<string, { code: number; out: string; error: string }> & { commit: string };
    expect(data.missing?.code).toBe(1);
    expect(data.missing?.error).toContain("runtime missing");
    expect(data.unlinked?.code).toBe(1);
    expect(data.unlinked?.error).toContain("--link");
    expect(data.stableVerified?.code).toBe(0);
    expect(data.stableVerified?.out.trim()).toBe("DelendAI 0.3.0");
    expect(data.unknown?.code).toBe(1);
    expect(data.unknown?.error).toContain("unknown argument");
    expect(data.verified?.code).toBe(0);
    expect(data.verified?.out.trim()).toBe(`DelendAI 0.3.0 ${data.commit}`);
    expect(data.dirty?.code).toBe(1);
    expect(data.dirty?.error).toContain("tracked changes");
    expect(data.moved?.code).toBe(1);
    expect(data.moved?.error).toContain("expected commit");
    expect(data.mismatch?.code).toBe(1);
    expect(data.mismatch?.error).toContain("core version differs");
  }, 30000);

  test("installs the git guard from the runtime that runs the command", () => {
    const result = spawnSync("bun", ["-e", probe, fromRoot("scripts/integrations/delendai-runtime.sh")], {
      encoding: "utf8", timeout: 30000,
    });
    expect(result.status, result.stderr).toBe(0);
    const data = JSON.parse(result.stdout) as { guardCalls: number; brokenGuard: { code: number; error: string }; withoutCommand: { code: number; out: string; error: string } };
    // The verifier asks the command to install the hooks.
    expect(data.guardCalls).toBeGreaterThan(0);
    // A hook that is not in place is a guard that would judge by other rules
    // than the one that writes the ref: the verifier says so.
    expect(data.brokenGuard.code).toBe(1);
    expect(data.brokenGuard.error).toContain("the git guard is not in place");
    expect(data.brokenGuard.error).toContain("reference-transaction");
    // Without the command there is no guard to check, and that is not a
    // broken runtime: it is said out loud and the verification goes on.
    expect(data.withoutCommand.code).toBe(0);
    expect(data.withoutCommand.out.trim()).toBe("DelendAI 0.3.0");
    expect(data.withoutCommand.error).toContain("the delendai command is not on PATH");
  }, 30000);
});
