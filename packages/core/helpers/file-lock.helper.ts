/**
 * A lock between processes, for the files two of them can write.
 *
 * The atomic write protects against a **reader** seeing half a file.
 * It does not protect against two **writers**: each one reads the
 * state, adds its part and writes the whole thing back. The second
 * writer to finish wins, and the first one's change is gone.
 *
 * That is not hypothetical: a `push` from the CLI and a `push` from
 * the web application, on the same project, at the same time, lose one
 * of the two bindings (auditoria 2026-12-06, §3.4).
 *
 * The lock is a file created with `O_EXCL`, which the kernel makes
 * atomic: exactly one process creates it, the others wait. It works
 * between processes and between machines over a shared filesystem,
 * and it does not need a daemon.
 *
 * The wait is bounded and the lock has a deadline: a process that
 * dies holding the lock must not block the others forever.
 */
import { constants } from "node:fs";
import { mkdir, open, rm, stat, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

/** How long to wait for the lock, in milliseconds. */
const DEFAULT_TIMEOUT_MS = 5_000;

/** How long to wait between attempts, in milliseconds. */
const RETRY_MS = 25;

/** A lock older than this is considered abandoned and is taken over. */
const STALE_MS = 30_000;

/**
 * Runs `body` holding the lock of `lockPath`.
 *
 * If the lock cannot be taken in time, `body` runs **anyway**: a
 * binding that cannot be locked is still better written than lost,
 * and refusing would break a push that had nothing to do with the
 * contention.
 */
export async function withFileLock<T>(
  lockPath: string,
  body: () => Promise<T>,
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  await mkdir(dirname(lockPath), { recursive: true });
  const tomado = await tryTake(lockPath);
  if (!tomado) {
    // The lock is busy: wait for it, up to the deadline.
    while (Date.now() < deadline) {
      await sleep(RETRY_MS);
      if (await tryTake(lockPath)) break;
    }
  }
  try {
    return await body();
  } finally {
    await rm(lockPath, { force: true }).catch(() => undefined);
  }
}

/**
 * Takes the lock if it is free, or if the one there was abandoned.
 *
 * Returns whether the lock is now ours.
 */
async function tryTake(lockPath: string): Promise<boolean> {
  try {
    const handle = await open(lockPath, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY);
    try {
      await handle.writeFile(String(process.pid));
    } finally {
      await handle.close();
    }
    return true;
  } catch {
    // It exists: is it abandoned?
    const info = await stat(lockPath).catch(() => undefined);
    if (info === undefined) return false;
    if (Date.now() - info.mtimeMs < STALE_MS) return false;
    // Stale: the process that held it died. Take it over.
    await rm(lockPath, { force: true }).catch(() => undefined);
    return tryTake(lockPath);
  }
}

/** Waits without blocking the thread. */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Writes a file creating its directory. Used to prepare a lock in tests. */
export async function writeLockFixture(path: string, content: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, content, "utf8");
}
