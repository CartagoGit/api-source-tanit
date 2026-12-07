/**
 * The context of the scan that is running right now.
 *
 * The walk that lists the files is called from twenty-six scanners,
 * and each of them has its own idea of what it needs. Threading a
 * "tell me what you skipped" channel through all of them would mean
 * touching all of them for the same reason, and the next scanner
 * would forget it.
 *
 * `AsyncLocalStorage` gives the same thing without the plumbing: the
 * pipeline opens the context, every `await` below it keeps it, and
 * the walk reads it when it has something to report. A scanner that
 * never heard of this still lands in the right context, because the
 * context travels with the call chain, not with the arguments.
 *
 * Without it the walk still skips the file — but nobody says so, and
 * a silent skip reads as "that file declares no endpoints", which is
 * a different and wrong statement.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import type { IScanContext } from "../../contracts/interfaces/core/scan-context.interface.js";

/** The context in flight. `undefined` outside a scan. */
const storage = new AsyncLocalStorage<IScanContext>();

/**
 * Runs `body` inside a scan context.
 *
 * Everything `body` awaits — including work started by a scanner it
 * calls — runs in the same context.
 */
export function withScanContext<T>(context: IScanContext, body: () => T): T {
  return storage.run(context, body);
}

/** The scan context in flight, if there is one. */
export function currentScanContext(): IScanContext | undefined {
  return storage.getStore();
}

/**
 * Records a warning in the scan in flight.
 *
 * Outside a scan there is nobody to tell, and inventing a place to
 * put it would only move the silence somewhere else.
 */
export function reportScanWarning(message: string): void {
  storage.getStore()?.warnings.push(message);
}

/**
 * Thrown when a scan is cancelled.
 *
 * The session translates it into its own `SessionAbortedError`, which
 * is what the callers of the session know about.
 */
export class ScanAbortedError extends Error {
  constructor(message = "The scan was cancelled") {
    super(message);
    this.name = "ScanAbortedError";
  }
}

/** Is this error a cancellation? */
export function isScanAborted(error: unknown): boolean {
  return error instanceof ScanAbortedError || (error instanceof Error && error.name === "AbortError");
}
