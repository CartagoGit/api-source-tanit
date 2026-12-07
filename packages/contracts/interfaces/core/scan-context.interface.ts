/**
 * The context of the scan that is running right now.
 *
 * It travels with the asynchronous call chain, not with the
 * arguments: the walk that lists the files is called from
 * twenty-six scanners, and threading a "tell me what you skipped"
 * channel through all of them would mean touching all of them for
 * the same reason.
 */

/** What a scan is doing right now. */
export interface IScanContext {
  /** What the scan skipped, in the order it skipped it. */
  readonly warnings: string[];
  /** Stops the scan where it is. */
  readonly signal?: { readonly aborted: boolean };
}
