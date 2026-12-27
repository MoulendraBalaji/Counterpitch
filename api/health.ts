import { withJsonHandler, sendJson } from "./_lib/http.js";
import { getEnv, isMockMode } from "./_lib/env.js";
import { z } from "zod";

export default withJsonHandler(
  {
    allowedMethods: ["GET", "OPTIONS"],
    schema: z.looseObject({}),
    requireSession: false,
    createSessionIfMissing: false,
    rateLimit: { route: "health", ipMax: 1200, windowSec: 60, scope: "ip" },
  },
  ({ res, requestId }) => {
    const env = getEnv();
    sendJson(res, 200, {
      ok: true,
      requestId,
      mode: isMockMode() ? "mock" : "live",
      configured: Boolean(env.SARVAM_API_SUBSCRIPTION_KEY) || isMockMode(),
    }, requestId);
  },
);
