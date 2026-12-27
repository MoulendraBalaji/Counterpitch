import { withJsonHandler, sendJson } from "./_lib/http.js";
import { clearSessionCookie, deleteSession } from "./_lib/session.js";
import { z } from "zod";

export default withJsonHandler(
  {
    allowedMethods: ["POST", "OPTIONS"],
    schema: z.looseObject({}),
    requireSession: true,
    maxBodyBytes: 2048,
    rateLimit: { route: "reset", ipMax: 200, windowSec: 60, scope: "ip" },
  },
  async ({ req, res, requestId, session }) => {
    await deleteSession(session.id);
    clearSessionCookie(res, req);
    sendJson(res, 200, { requestId, cleared: true }, requestId);
  },
);
