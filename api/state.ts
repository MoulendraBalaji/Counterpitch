import { withJsonHandler, sendJson } from "./_lib/http.js";
import { z } from "zod";

export default withJsonHandler(
  {
    allowedMethods: ["GET", "OPTIONS"],
    schema: z.looseObject({}),
    requireSession: true,
    rateLimit: { route: "state", ipMax: 1200, windowSec: 60, scope: "ip" },
  },
  ({ res, requestId, session }) => {
    sendJson(res, 200, {
      requestId,
      turns: session.turns.length,
      scores: session.scores,
      scenario: session.scenario ?? null,
      currentQuestion: session.currentQuestion ?? null,
      createdAt: session.createdAt,
    }, requestId);
  },
);
