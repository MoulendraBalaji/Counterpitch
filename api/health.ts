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
    const keyConfigured = Boolean(env.SARVAM_API_SUBSCRIPTION_KEY) || isMockMode();
    const voiceAgentsConfigured = Boolean(
      env.SARVAM_ORG_ID.trim() && env.SARVAM_WORKSPACE_ID.trim() && env.SARVAM_AGENT_APP_ID.trim(),
    );

    sendJson(res, 200, {
      ok: true,
      requestId,
      mode: isMockMode() ? "mock" : "live",
      configured: keyConfigured,
      sarvam: {
        chatModel: env.SARVAM_CHAT_MODEL,
        chatEndpoint: env.SARVAM_CHAT_ENDPOINT,
        sttModel: env.SARVAM_STT_MODEL,
        ttsModel: env.SARVAM_TTS_MODEL,
        tokenFactory: env.SARVAM_CHAT_ENDPOINT.startsWith("/v2/"),
        prism: keyConfigured,
        dictate: keyConfigured,
        translate: keyConfigured,
        documentAi: keyConfigured,
        contentStudio: keyConfigured,
        voiceAgentsConfigured,
      },
    }, requestId);
  },
);
