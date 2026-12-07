/**
 * What a service's own files declare: its base URL and its auth
 * scheme, and what the search cost to find them.
 *
 * These are contracts because the pipeline reads them and the
 * session reports them: a type declared next to the function that
 * produced it would drag that function along with every consumer
 * that only wants to name the shape.
 */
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

