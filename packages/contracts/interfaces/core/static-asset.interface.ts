/**
 * The shapes of the static assets the local servers serve.
 *
 * They are contracts because **two** servers speak them —the web
 * interface the CLI serves and the desktop app in the browser— and
 * because the app reads the token off the served page. The server that
 * reads the file and the one that builds the response are different
 * files; what they agree on is what they say.
 */

/** Where in the served HTML the token is planted. */
export type TokenTarget = "html" | "script";

/** A file that was found and read. */
export interface IAsset {
  /** The original bytes, regardless of media type. */
  readonly contents: Uint8Array<ArrayBuffer>;
  /** The content type to serve it with. */
  readonly type: string;
  /** Whether it is the page (and so where the token goes). */
  readonly isPage: boolean;
}

/** A missing file may fall back to the SPA. A refused path may not. */
export type StaticAssetRead = IAsset | "outside-root" | null;
/** Reads responses from a host-provided static source. */
export type StaticAssetReader = (pathname: string) => Promise<StaticAssetRead>;

/** An entry in the standalone executable's immutable asset manifest. */
export interface IEmbeddedStaticFile {
  readonly name: string;
  arrayBuffer(): Promise<ArrayBuffer>;
}
