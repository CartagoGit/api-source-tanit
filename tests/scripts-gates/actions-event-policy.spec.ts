/**
 * La politica de eventos de GitHub Actions: la declaracion, el gate y
 * el plan que la aplica.
 *
 * ## Por que esto tiene test
 *
 * Porque el fallo que vigila **no se ve**. Un workflow que dispara con
 * `pull_request_target` en un repositorio publico no arranca: no
 * falla, no pone ningun check en rojo, no aparece en la lista de
 * checks. El bot que aprueba los PR deja de aprobarlos y el PR se
 * queda esperando una aprobacion que no llega. Un gate que nadie ve
 * fallar es un gate que no vigila nada.
 *
 * El test comprueba las dos mitades: que el gate **falla** cuando la
 * politica no esta, no permite el evento o no cubre el workflow (si
 * no, el gate no vigila nada) y que **pasa** con el repo de verdad (si
 * no, el gate es ruido).
 *
 * El gate es un script de Bun porque necesita `Bun.YAML`. Los tests
 * corren bajo Node, asi que lo invocan como proceso —que es
 * exactamente como lo invoca la CI.
 */
import { describe, expect, test } from "vitest";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { REPO_ROOT } from "../../scripts/helpers/root.helper.js";
import {
  IExistingPolicy,
  IPolicyBody,
  planPolicyUpdate,
} from "../../scripts/helpers/actions-policy.helper.js";

const execFileAsync = promisify(execFile);

const GATE = join(REPO_ROOT, "scripts", "gates", "lint-actions-event-policy.script.ts");

interface IRunResult {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

/** Corre el gate sobre un arbol de mentira, como proceso. */
async function runGate(root: string): Promise<IRunResult> {
  try {
    const { stdout, stderr } = await execFileAsync("bun", [GATE, `--root=${root}`], {
      cwd: REPO_ROOT,
    });
    return { code: 0, stdout, stderr };
  } catch (error) {
    const failure = error as { code?: number; stdout?: string; stderr?: string };
    return {
      code: failure.code ?? 1,
      stdout: failure.stdout ?? "",
      stderr: failure.stderr ?? "",
    };
  }
}

/** La declaracion tal y como la escribe el repo. */
const DECLARACION: IPolicyBody = {
  name: "Permitir pull_request_target para el bot que aprueba los PR del dueno",
  enforcement: "active",
  conditions: {
    workflow_path: { include: [".github/workflows/auto-approve.yml"], exclude: [] },
  },
  rules: [
    {
      type: "restrict_action_events",
      parameters: {
        allowed_events: [
          "push",
          "pull_request",
          "pull_request_target",
          "workflow_run",
          "workflow_dispatch",
          "schedule",
          "release",
        ],
      },
    },
  ],
};

/** El workflow que dispara con el evento bloqueado. */
const WORKFLOW_APROVE = [
  "name: auto-approve",
  "on:",
  "  pull_request_target:",
  "    types: [opened]",
  "jobs:",
  "  approve:",
  "    runs-on: ubuntu-latest",
  "    steps:",
  "      - run: echo hola",
  "",
].join("\n");

/** Un workflow que dispara con un evento corriente. */
const WORKFLOW_PUSH = [
  "name: validate",
  "on:",
  "  push:",
  "    branches: [main, develop]",
  "jobs:",
  "  build:",
  "    runs-on: ubuntu-latest",
  "    steps:",
  "      - run: echo hola",
  "",
].join("\n");

/** Escribe un arbol con la declaracion y los workflows. */
async function writeTree(
  root: string,
  opciones: {
    declaracion?: IPolicyBody | "ausente";
    workflows?: Record<string, string>;
  } = {},
): Promise<void> {
  const declaracion = opciones.declaracion ?? DECLARACION;
  if (declaracion !== "ausente") {
    await mkdir(join(root, ".github"), { recursive: true });
    await writeFile(
      join(root, ".github", "actions-policy.json"),
      JSON.stringify(declaracion, null, 2),
      "utf8",
    );
  }
  const workflows = opciones.workflows ?? {
    "auto-approve.yml": WORKFLOW_APROVE,
    "validate.yml": WORKFLOW_PUSH,
  };
  if (Object.keys(workflows).length > 0) {
    await mkdir(join(root, ".github", "workflows"), { recursive: true });
    for (const [nombre, contenido] of Object.entries(workflows)) {
      await writeFile(join(root, ".github", "workflows", nombre), contenido, "utf8");
    }
  }
}

/** Una politica que ya existe, con la forma que devuelve la API. */
function existing(over: Partial<IExistingPolicy> = {}): IExistingPolicy {
  return {
    id: 25144,
    name: DECLARACION.name,
    enforcement: DECLARACION.enforcement,
    rules: DECLARACION.rules,
    conditions: DECLARACION.conditions,
    ...over,
  };
}

describe("la politica de eventos de GitHub Actions", () => {
  test("el repo declara una politica que cubre el bot que aprueba los PR", async () => {
    const resultado = await runGate(REPO_ROOT);
    expect(resultado.code).toBe(0);
    expect(resultado.stdout).toContain("lint:actions-event-policy");
  });

  test("sin declaracion el gate falla y nombra lo que falta", async () => {
    const root = await mkdtemp(join(tmpdir(), "tanit-policy-"));
    try {
      await writeTree(root, { declaracion: "ausente" });
      const resultado = await runGate(root);
      expect(resultado.code).toBe(1);
      expect(resultado.stderr).toContain("actions-policy.json");
      expect(resultado.stderr).toContain("pull_request_target");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("una politica que no permite el evento bloqueado el gate la coge", async () => {
    const root = await mkdtemp(join(tmpdir(), "tanit-policy-"));
    try {
      const sinEvento: IPolicyBody = {
        ...DECLARACION,
        rules: [
          {
            type: "restrict_action_events",
            parameters: { allowed_events: ["push", "pull_request"] },
          },
        ],
      };
      await writeTree(root, { declaracion: sinEvento });
      const resultado = await runGate(root);
      expect(resultado.code).toBe(1);
      expect(resultado.stderr).toContain("pull_request_target");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("un workflow con el evento bloqueado que la politica no cubre el gate lo coge", async () => {
    const root = await mkdtemp(join(tmpdir(), "tanit-policy-"));
    try {
      await writeTree(root, {
        declaracion: {
          ...DECLARACION,
          conditions: {
            workflow_path: { include: [".github/workflows/otro.yml"], exclude: [] },
          },
        },
        workflows: {
          "auto-approve.yml": WORKFLOW_APROVE,
          "otro.yml": WORKFLOW_PUSH,
        },
      });
      const resultado = await runGate(root);
      expect(resultado.code).toBe(1);
      expect(resultado.stderr).toContain("auto-approve.yml");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("una politica en evaluate no desactiva la politica por defecto", async () => {
    const root = await mkdtemp(join(tmpdir(), "tanit-policy-"));
    try {
      await writeTree(root, { declaracion: { ...DECLARACION, enforcement: "evaluate" } });
      const resultado = await runGate(root);
      expect(resultado.code).toBe(1);
      expect(resultado.stderr).toContain("active");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("un workflow con un evento que la politica no permite el gate lo coge", async () => {
    const root = await mkdtemp(join(tmpdir(), "tanit-policy-"));
    try {
      await writeTree(root, {
        workflows: {
          "auto-approve.yml": WORKFLOW_APROVE,
          "aviso.yml": [
            "name: aviso",
            "on:",
            "  repository_dispatch:",
            "jobs:",
            "  avisar:",
            "    runs-on: ubuntu-latest",
            "",
          ].join("\n"),
        },
      });
      const resultado = await runGate(root);
      expect(resultado.code).toBe(1);
      expect(resultado.stderr).toContain("repository_dispatch");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("la politica que ya esta aplicada no se toca: aplicar dos veces no deja dos politicas", () => {
    const primera = planPolicyUpdate([], DECLARACION);
    expect(primera.action).toBe("create");

    // Lo que la API devolveria tras aplicar ese plan.
    const aplicada: IExistingPolicy = existing();
    const segunda = planPolicyUpdate([aplicada], DECLARACION);
    expect(segunda.action).toBe("none");
  });

  test("una politica con otro cuerpo se actualiza en vez de duplicarse", () => {
    const desactualizada = existing({
      enforcement: "evaluate",
      rules: [
        {
          type: "restrict_action_events",
          parameters: { allowed_events: ["push"] },
        },
      ],
    });
    const plan = planPolicyUpdate([desactualizada], DECLARACION);
    expect(plan.action).toBe("update");
    if (plan.action === "update") expect(plan.id).toBe(25144);
  });
});
