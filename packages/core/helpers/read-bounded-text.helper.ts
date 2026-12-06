import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { MAX_SCANNED_FILE_BYTES } from "../../contracts/constants/core/runtime-limits.constant.js";
import { reportScanWarning } from "./scan-context.helper.js";

/** How to open the file. */
export interface IBoundedReadOptions {
  /**
   * Follow a symbolic link to the file it points at.
   *
   * Off by default: `O_NOFOLLOW` is what makes the read refuse to
   * open a link, and that matters where the path comes from a user
   * (a manifest, a binding). The **scanner** reads code, and a link
   * to code inside the project is legitimate — the walk already
   * checked where it points.
   */
  readonly followSymlinks?: boolean;
}

/** Read at most one byte over the limit, even if the file grows after stat. */
export async function readBoundedText(
  path: string,
  limit: number,
  options: IBoundedReadOptions = {},
): Promise<{ text: string; bytes: number }> {
  const flags =
    constants.O_RDONLY |
    constants.O_NONBLOCK |
    (options.followSymlinks === true ? 0 : constants.O_NOFOLLOW);
  const file = await open(path, flags);
  try {
    const details = await file.stat();
    if (!details.isFile()) throw new Error("Expected a regular file");
    if (details.size > limit) throw new Error(`file size limit (${limit} bytes) exceeded`);
    const buffer = Buffer.alloc(limit + 1);
    let bytes = 0;
    while (bytes < buffer.length) {
      const result = await file.read(buffer, bytes, buffer.length - bytes, bytes);
      if (result.bytesRead === 0) break;
      bytes += result.bytesRead;
    }
    if (bytes > limit) throw new Error(`file size limit (${limit} bytes) exceeded`);
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(buffer.subarray(0, bytes)), bytes };
  } finally {
    await file.close();
  }
}

/**
 * Reads a source file with a budget, and says so when it does not fit.
 *
 * The budget has to be applied **when the file is read**, not only
 * when it is found: a file can grow between the walk and the read,
 * and the incremental paths do not always go through the walk at all
 * (auditoria 2026-12-06, §3.2).
 *
 * A file over the budget throws, exactly as `readBoundedText` does:
 * the caller skips it, the same as it would skip an unreadable one.
 * The difference is that here the user is **told**: a silent skip
 * reads as "that file declares no endpoints", which is a different
 * and wrong statement.
 */
export async function readSourceText(
  path: string,
  limit: number = MAX_SCANNED_FILE_BYTES,
): Promise<string> {
  try {
    const { text } = await readBoundedText(path, limit, { followSymlinks: true });
    return text;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes("file size limit")) {
      reportScanWarning(
        `Skipped '${path}': it is over the ${limit} bytes a scanned file may have.`,
      );
    }
    throw error;
  }
}
