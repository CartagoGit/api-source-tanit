/**
 * The fixed numbers and names that govern execution.
 *
 * Each one is read by more than one place, which is what makes them
 * a contract and not an internal detail: the value adjuster and the
 * test that checks it cannot each keep their own.
 */

/**
 * How many files are read in parallel when scanning.
 *
 * Not one (pointlessly slow) and not unbounded (a large project opens
 * thousands of descriptors and the OS starts refusing). Sixteen is
 * the measured point past which it stops improving.
 */
export const READ_CONCURRENCY = 16;

/**
 * How many detectors run in parallel inside
 * `DiscoveryOrchestrator.detectAllWithDiagnostics()` (x00064).
 *
 * 8 is the measured sweet spot for cold-cache project analysis:
 * the bulk of detector cost is filesystem-bound, and going higher
 * saturates the SSD queue. Lower than `READ_CONCURRENCY` (16)
 * because each detector does its own manifest reads internally
 * — 8 detectors × 2 reads each ≈ 16 in-flight reads.
 */
export const DISCOVERY_CONCURRENCY = 8;

/**
 * Biggest source file the scanners are willing to read (2 MiB).
 *
 * The same budget `openapi.scanner.ts` uses for a specification: a
 * document that describes an API is text, and 2 MiB of it is already
 * far more than any real one.
 *
 * Above it the file is not read. Not truncated, not read in pieces:
 * **not read**. A generated file of 200 MB must not become a 200 MB
 * string in the middle of a scan — and the walk, which is the one
 * place that decides which files exist, is where that decision
 * belongs.
 */
export const MAX_SCANNED_FILE_BYTES = 2 * 1024 * 1024;

/**
 * How many bytes one service's files may contribute to a scan (64 MiB).
 *
 * The per-file budget (`MAX_SCANNED_FILE_BYTES`) says how big **one**
 * file may be; this says how much a single service may add up. Without
 * it, a project of a thousand files of half a megabyte is half a
 * gigabyte read to look for two declarations that live in a manifest
 * near the root.
 *
 * It is a safety net, not the mechanism: the scan looks for the
 * declarations file by file and stops as soon as it has them, so the
 * budget is only reached when the declarations are **not** there.
 */
export const MAX_SCAN_BYTES_PER_SERVICE = 64 * 1024 * 1024;

/**
 * How long `watch` waits before regenerating after a change.
 *
 * A save in an editor fires several events in quick succession;
 * without a debounce, the collection regenerates three times per
 * Ctrl+S.
 */
export const DEFAULT_DEBOUNCE_MS = 300;

/**
 * Environment variable that constrains where the output can be written.
 *
 * Empty when a human invokes it: `--output-dir /wherever` is a legit
 * use. **The MCP plugin** sets this when invoking the CLI, because
 * there the path is chosen by an agent and a `../` would write
 * outside the project.
 *
 * The name is shared by whoever writes it (the plugin) and whoever
 * reads it (`ensureOutputDir`), so it lives where both can see it.
 */
export const CONTAINMENT_ROOT_VAR = "POSTMAN_CONTAIN_ROOT";
