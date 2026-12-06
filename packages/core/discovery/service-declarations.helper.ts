/**
 * The two declarations a service's own files carry: its base URL and
 * its auth scheme.
 *
 * They used to be looked for in the **concatenation** of every file
 * the service has. That cost the whole project in memory: a thousand
 * files of half a megabyte are half a gigabyte retained to read two
 * declarations that live in a manifest near the root.
 *
 * They are read file by file instead. The first match still wins —
 * the same one the concatenation found, because the order of the
 * files is the order of the matches — and the walk stops as soon as
 * both are found, so the common case reads a handful of files.
 *
 * The per-file budget (`MAX_SCANNED_FILE_BYTES`) says how big one
 * file may be; the per-service budget (`MAX_SCAN_BYTES_PER_SERVICE`)
 * says how much the service may add up. The second one is only
 * reached when the declarations are **not** there, which is exactly
 * the case where reading everything is pure waste.
 */
import { readBoundedText } from "../helpers/read-bounded-text.helper.js";

/** The base URL a service declares. */
const BASE_URL = /(?:baseUrl|base_url)\s*[=:]\s*["']([^"']+)["']/;

/** The auth scheme a service declares. */
const AUTH_SCHEME = /(?:scheme|auth_kind)\s*[=:]\s*["'](oauth2|apiKey|bearer)["']/;

/** What the search found, and what it cost. */
export interface IServiceDeclarations {
  /** The first base URL declared, if any. */
  readonly baseUrl?: string;
  /** The first auth scheme declared, if any. */
  readonly authScheme?: string;
  /** How many bytes were read. */
  readonly bytesRead: number;
  /** How many files were read. */
  readonly filesRead: number;
  /** The budget ran out before the files did. */
  readonly truncated: boolean;
}

/**
 * The limits the search runs under.
 *
 * They are arguments and not constants so the search can be measured
 * with small numbers: the behaviour under a real budget is the same
 * behaviour under a small one.
 */
export interface IServiceDeclarationLimits {
  /** How big one file may be. */
  readonly maxFileBytes: number;
  /** How much the whole service may add up. */
  readonly maxTotalBytes: number;
}

/**
 * Looks for the base URL and the auth scheme in a service's files.
 *
 * Never throws: a file that cannot be read — because it is missing,
 * because it is over the budget, because it is not text — is skipped,
 * and the search goes on with the next one. That is what the
 * concatenation did too, and a service without a manifest is normal.
 */
export async function findServiceDeclarations(
  files: ReadonlyArray<string>,
  limits: IServiceDeclarationLimits,
): Promise<IServiceDeclarations> {
  let baseUrl: string | undefined;
  let authScheme: string | undefined;
  let bytesRead = 0;
  let filesRead = 0;
  let truncated = false;

  for (const file of files) {
    // Both declarations are already known: the rest of the files
    // cannot change the answer.
    if (baseUrl !== undefined && authScheme !== undefined) break;

    if (bytesRead >= limits.maxTotalBytes) {
      truncated = true;
      break;
    }

    try {
      const { text, bytes } = await readBoundedText(file, limits.maxFileBytes);
      bytesRead += bytes;
      filesRead += 1;
      baseUrl ??= BASE_URL.exec(text)?.[1];
      authScheme ??= AUTH_SCHEME.exec(text)?.[1];
    } catch {
      // A missing file is a normal legacy case, and a file over the
      // budget is skipped on purpose.
    }
  }

  return {
    ...(baseUrl !== undefined ? { baseUrl } : {}),
    ...(authScheme !== undefined ? { authScheme } : {}),
    bytesRead,
    filesRead,
    truncated,
  };
}
