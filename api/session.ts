import { withJsonHandler, sendJson } from "./_lib/http.js";
import { createSession, clearSessionCookie } from "./_lib/session.js";
import { z } from "zod";

export default withJsonHandler(
  {
    allowedMethods: ["POST", "OPTIONS"],
    schema: z.looseObject({}),
    requireSession: false,
    createSessionIfMissing: false,
    maxBodyBytes: 2048,
    rateLimit: { route: "session", ipMax: 200, windowSec: 60, scope: "ip" },
  },
  async ({ req, res, requestId }) => {
    clearSessionCookie(res, req);
    const session = await createSession(res, req);
    sendJson(res, 201, {
      requestId,
      sessionId: session.id,
      createdAt: session.createdAt,
    }, requestId);
  },
);
