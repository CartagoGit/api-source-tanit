import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  cancelSessionOpening,
  closeAllSessions,
  getSession,
  openSession,
} from "../../../packages/core/session/project-session.service.js";
import { SessionAbortedError, SessionClosedError } from "../../../packages/core/session/session-error.js";
import { ScanAbortedError } from "../../../packages/core/helpers/scan-context.helper.js";
import type { IDiscoveryOrchestrator } from "../../../packages/contracts/interfaces/core/scanner.interface.js";

const closeWatcher = vi.hoisted(() => vi.fn());
vi.mock("node:fs", async (importOriginal) => ({
  ...await importOriginal<typeof import("node:fs")>(),
  watch: vi.fn(() => ({ close: closeWatcher })),
}));
/** The pipeline, so the test can see the signal the scan was given. */
const generateCollectionsMock = vi.hoisted(() =>
  vi.fn(
    async (
      _projectRoot: string,
      _options: unknown,
      _signal?: { readonly aborted: boolean },
    ) => [] as unknown[],
  ),
);
vi.mock("../../../packages/core/discovery/generation.pipeline.js", () => ({
  generateCollections: generateCollectionsMock,
}));

const orchestrator: IDiscoveryOrchestrator = {
  detectAll: async () => [],
  detectAllWithDiagnostics: async () => ({ detected: [], diagnostics: [] }),
  forceFramework: async () => null,
  supportedFrameworks: () => [],
};
const root = "/lifecycle/one";
const options = { generationOptions: { orchestrator }, watch: true };

beforeEach(() => {
  closeAllSessions();
  closeWatcher.mockReset();
  generateCollectionsMock.mockReset();
  generateCollectionsMock.mockImplementation(async () => []);
});
afterEach(closeAllSessions);

describe("session lifecycle", () => {
  test("close emits once after unregistering, releases watcher and rejects new listeners", async () => {
    const session = await openSession(root, options);
    const closed = vi.fn(() => {
      expect(getSession(root)).toBeNull();
      session.close(); // Closing from a close observer remains idempotent.
    });
    session.on("session-closed", closed);
    session.close();
    session.close();
    expect(closed).toHaveBeenCalledExactlyOnceWith({ sessionId: session.id, projectRoot: root });
    expect(closeWatcher).toHaveBeenCalledTimes(1);
    expect(() => session.current()).toThrow(SessionClosedError);
    expect(() => session.on("snapshot-ready", vi.fn())).toThrow(SessionClosedError);
  });

  test("a throwing observer cannot prevent later lifecycle observers or cleanup", async () => {
    const session = await openSession(root, options);
    session.on("session-closed", () => { throw new Error("observer failed"); });
    const otherOwner = vi.fn();
    session.on("session-closed", otherOwner);
    expect(() => session.close()).toThrow(AggregateError);
    expect(otherOwner).toHaveBeenCalledExactlyOnceWith({ sessionId: session.id, projectRoot: root });
    expect(getSession(root)).toBeNull();
    expect(closeWatcher).toHaveBeenCalledTimes(1);
    expect(() => session.current()).toThrow(SessionClosedError);
    expect(() => session.close()).not.toThrow();
    expect(otherOwner).toHaveBeenCalledTimes(1);
  });

  test("watcher disposal failure still releases identity and handlers", async () => {
    const session = await openSession(root, options);
    closeWatcher.mockImplementationOnce(() => { throw new Error("watcher failed"); });
    expect(() => session.close()).toThrow(AggregateError);
    expect(getSession(root)).toBeNull();
    expect(() => session.on("session-closed", vi.fn())).toThrow(SessionClosedError);
    expect(() => session.close()).not.toThrow();
    expect(closeWatcher).toHaveBeenCalledTimes(1);
  });

  test("closeAll notifies and closes every session even if one observer fails", async () => {
    const first = await openSession(root, options);
    const secondRoot = "/lifecycle/two";
    const second = await openSession(secondRoot, options);
    const firstClosed = vi.fn(() => { throw new Error("first observer failed"); });
    const secondClosed = vi.fn();
    first.on("session-closed", firstClosed);
    second.on("session-closed", secondClosed);
    expect(() => closeAllSessions()).toThrow(AggregateError);
    expect(firstClosed).toHaveBeenCalledTimes(1);
    expect(secondClosed).toHaveBeenCalledExactlyOnceWith({ sessionId: second.id, projectRoot: secondRoot });
    expect(getSession(root)).toBeNull();
    expect(getSession(secondRoot)).toBeNull();
    expect(closeWatcher).toHaveBeenCalledTimes(2);
    expect(() => closeAllSessions()).not.toThrow();
  });

  test("reopening the same root has a new identity unaffected by an old repeated close", async () => {
    const first = await openSession(root, options);
    first.close();
    const second = await openSession(root, options);
    first.close();
    expect(second.id).not.toBe(first.id);
    expect(getSession(root)).toBe(second);
    expect(second.current().sessionId).toBe(second.id);
  });

  test("settings updates retain lifecycle listeners and the stable session identity", async () => {
    const session = await openSession(root, options);
    const closed = vi.fn();
    session.on("session-closed", closed);
    await session.configure({ collectionName: "Updated" });
    expect(closed).not.toHaveBeenCalled();
    session.close();
    expect(closed).toHaveBeenCalledExactlyOnceWith({ sessionId: session.id, projectRoot: root });
  });
});

/**
 * Cancelling has to stop the **work**, not only the waiter.
 *
 * Before the fix the scan ran to its end and the result was thrown
 * away at the last moment: the CPU and the memory were spent anyway,
 * and cancelling a big project took exactly as long as scanning it.
 */
describe("cancelling a scan", () => {
  test("a cancelled scan stops before finishing and publishes no result", async () => {
    const controller = new AbortController();
    let seen: { readonly aborted: boolean } | undefined;
    generateCollectionsMock.mockImplementation(
      async (_projectRoot: string, _options: unknown, signal?: { readonly aborted: boolean }) => {
        seen = signal;
        // The user cancels while the scan is running.
        controller.abort();
        // The scan sees the signal, because it was given one.
        expect(signal?.aborted).toBe(true);
        throw new ScanAbortedError();
      },
    );

    await expect(
      openSession(root, { ...options, signal: controller.signal }),
    ).rejects.toThrow(SessionAbortedError);
    expect(seen).toBeDefined();
    expect(getSession(root)).toBeNull();
  });

  test("a scan that is not cancelled walks the same as before", async () => {
    const controller = new AbortController();
    let seen: { readonly aborted: boolean } | undefined;
    generateCollectionsMock.mockImplementation(
      async (_projectRoot: string, _options: unknown, signal?: { readonly aborted: boolean }) => {
        seen = signal;
        return [];
      },
    );

    const session = await openSession(root, { ...options, signal: controller.signal });
    expect(seen?.aborted).toBe(false);
    expect(getSession(root)).toBe(session);
    expect(session.current().sessionId).toBe(session.id);
  });

  test("cancelling a session shared by two calls does not cancel the scan while the other call is alive", async () => {
    const controller = new AbortController();
    let release: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    let seen: { readonly aborted: boolean } | undefined;
    generateCollectionsMock.mockImplementation(
      async (_projectRoot: string, _options: unknown, signal?: { readonly aborted: boolean }) => {
        seen = signal;
        await gate;
        return [];
      },
    );

    // The first caller starts the scan; the second one joins it.
    const first = openSession(root, { ...options, signal: controller.signal });
    const second = openSession(root, options);
    // One caller walks away; the other one is still waiting.
    controller.abort();
    release?.();

    const session = await second;
    expect(session).toBeDefined();
    await expect(first).rejects.toThrow(SessionAbortedError);
    // The scan was not cancelled: somebody was still waiting for it.
    expect(seen?.aborted).toBe(false);
  });

  test("cancelar explicitamente detiene el escaneo en curso", async () => {
    // Cancelar a mano es distinto de que todos los llamantes se
    // vayan: el abortador es del escaneo, no de sus consumidores
    // (auditoria 2026-12-06, §3.1).
    let senal: { readonly aborted: boolean } | undefined;
    let liberado: (() => void) | undefined;
    const esperando = new Promise<void>((resolve) => { liberado = resolve; });
    generateCollectionsMock.mockImplementation(
      async (_projectRoot: string, _options: unknown, signal?: { readonly aborted: boolean }) => {
        senal = signal;
        // El escaneo esta trabajando: el usuario cancela mientras tanto.
        await esperando;
        return [];
      },
    );

    const apertura = openSession(root, options);
    // El escaneo ya ha recibido su senal.
    await vi.waitFor(() => expect(senal).toBeDefined());
    expect(cancelSessionOpening(root)).toBe(true);

    // Lo que importa no es solo que no se publique el resultado: es
    // que el trabajo se detenga. Con la senal sin abortar, el escaneo
    // sigue leyendo ficheros hasta el final (auditoria 2026-12-06,
    // §3.1).
    expect(senal?.aborted).toBe(true);

    liberado?.();
    await expect(apertura).rejects.toThrow(SessionAbortedError);
    expect(getSession(root)).toBeNull();
  });
});
