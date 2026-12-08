/**
 * `close.handler.ts` — release a session (or all sessions).
 *
 * `close({ projectRoot })` releases the session for that root.
 * `close({})` is reserved for symmetry with future slices — today
 * it returns `INVALID_INPUT` so the caller picks the right verb
 * (`close` with a root, or a future `close-all`). The
 * `close-all` semantics live in `closeAllSessions()` from the
 * session layer.
 */

import type { IHandler } from "./dispatcher.js";
import { CloseInputSchema, type CloseInput } from "./zod-schemas.js";
import { cancelSessionOpening, getSession } from "../session/project-session.service.js";
import { dropSubscriptionsForProject } from "./watch.handlers.js";
import { apiError } from "./error.js";

/** Resultado de cerrar sesiones de proyecto. */
import type { CloseOutput } from "../../contracts/interfaces/core/application-api.interface.js";
export type { CloseOutput } from "../../contracts/interfaces/core/application-api.interface.js";

/** Creates the handler that closes the given session. */
export function createCloseHandler(): IHandler<CloseInput, CloseOutput> {
  return {
    name: "close",
    input: CloseInputSchema,
    async handle(input) {
      if (!input.projectRoot) {
        throw apiError(
          "INVALID_INPUT",
          "close requires a projectRoot",
        );
      }
      const cancelledOpening = cancelSessionOpening(input.projectRoot);
      const session = getSession(input.projectRoot);
      if (!session) {
        return { closed: cancelledOpening ? 1 : 0 };
      }
      dropSubscriptionsForProject(input.projectRoot);
      session.close();
      return { closed: 1 };
    },
  };
}