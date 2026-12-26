import { withJsonHandler, sendJson } from "./_lib/http.ts";
import { getEnv, isMockMode } from "./_lib/env.ts";
import { z } from "zod";

export default withJsonHandler(
  {
    allowedMethods: ["GET", "OPTIONS"],
    schema: z.looseObject({}),
    requireSession: false,
    createSessionIfMissing: false,
    rateLimit: { max: 60, windowSec: 60, scope: "ip" },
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
