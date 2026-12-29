import {
  DocumentResponseSchema,
  ErrorResponseSchema,
  HintResponseSchema,
  ResetResponseSchema,
  StartRoundResponseSchema,
  TurnResponseSchema,
  TurnStageSchema,
  TranscribeResponseSchema,
  type DocumentResponse,
  type ErrorResponse,
  type HintRequest,
  type HintResponse,
  type StartRoundRequest,
  type StartRoundResponse,
  type SttMode,
  type TurnRequest,
  type TurnResponse,
  type TurnStage,
  type TranscribeResponse,
} from "../schemas/api";

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly requestId: string;

  constructor(opts: { status: number; code: string; message: string; requestId: string }) {
    super(opts.message);
    this.name = "ApiClientError";
    this.status = opts.status;
    this.code = opts.code;
    this.requestId = opts.requestId;
  }
}

async function parseError(res: Response, requestId: string): Promise<ErrorResponse> {
  const body: unknown = await res.json().catch(() => null);
  const parsed = ErrorResponseSchema.safeParse(body);
  if (parsed.success) return parsed.data;
  return {
    error: { code: "internal_error", message: "Something went wrong.", requestId },
  };
}

async function postJson<TOutput>(path: string, input: unknown, schema: { safeParse: (v: unknown) => { success: boolean; data?: TOutput } }): Promise<TOutput> {
  const controller = new AbortController();
  const timer = setTimeout(() => { controller.abort(); }, 35_000);
  let res: Response;
  try {
    res = await fetch(path, {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
      signal: controller.signal,
    });
  } catch {
    throw new ApiClientError({
      status: 0,
      code: "network_error",
      message: "Could not reach CounterPitch. Check your connection and try again.",
      requestId: "local",
    });
  } finally {
    clearTimeout(timer);
  }

  const requestId = res.headers.get("x-request-id") ?? "unknown";
  if (!res.ok) {
    const errBody = await parseError(res, requestId);
    throw new ApiClientError({
      status: res.status,
      code: errBody.error.code,
      message: errBody.error.message,
      requestId: errBody.error.requestId,
    });
  }

  const data: unknown = await res.json().catch(() => null);
  const parsed = schema.safeParse(data);
  if (!parsed.success || parsed.data === undefined) {
    throw new ApiClientError({
      status: res.status,
      code: "bad_response",
      message: "The server returned an unexpected response.",
      requestId,
    });
  }
  return parsed.data;
}

export interface SessionBootstrapResult {
  ok: boolean;
  createdAt: number | null;
}

export async function bootstrapSession(): Promise<SessionBootstrapResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => { controller.abort(); }, 10_000);
  try {
    const res = await fetch("/api/session", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: "{}",
      signal: controller.signal,
    });
    if (!res.ok) return { ok: false, createdAt: null };
    const data: unknown = await res.json().catch(() => null);
    if (typeof data === "object" && data !== null && "createdAt" in data && typeof (data as { createdAt?: unknown }).createdAt === "number") {
      return { ok: true, createdAt: (data as { createdAt: number }).createdAt };
    }
    return { ok: true, createdAt: Date.now() };
  } catch {
    return { ok: false, createdAt: null };
  } finally {
    clearTimeout(timer);
  }
}

export interface TurnStreamHooks {
  /** Called only when the API actually responds with an SSE stage stream. */
  onStreaming?: () => void;
  /** Called only for validated stage events sent by the API. */
  onStage?: (stage: TurnStage) => void;
}

/** Stage progress is surfaced only when the server streams real events; never inferred. */
export async function sendTurn(input: TurnRequest, hooks?: TurnStreamHooks): Promise<TurnResponse> {
  const controller = new AbortController();
  const timer = setTimeout(() => { controller.abort(); }, 35_000);
  const idempotencyKey = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `turn-${String(Date.now())}-${Math.random().toString(36).slice(2, 12)}`;
  let res: Response;
  try {
    try {
      res = await fetch("/api/turn", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKey,
          Accept: "application/json, text/event-stream",
        },
        body: JSON.stringify(input),
        signal: controller.signal,
      });
    } catch {
      throw new ApiClientError({
        status: 0,
        code: "network_error",
        message: "Could not reach CounterPitch. Check your connection and try again.",
        requestId: "local",
      });
    }

    const requestId = res.headers.get("x-request-id") ?? "unknown";
    if (!res.ok) {
      const errBody = await parseError(res, requestId);
      throw new ApiClientError({
        status: res.status,
        code: errBody.error.code,
        message: errBody.error.message,
        requestId: errBody.error.requestId,
      });
    }

    const contentType = res.headers.get("content-type") ?? "";
    if (!contentType.includes("text/event-stream")) {
      const data: unknown = await res.json().catch(() => null);
      const parsed = TurnResponseSchema.safeParse(data);
      if (!parsed.success) {
        throw new ApiClientError({
          status: res.status,
          code: "bad_response",
          message: "The server returned an unexpected response.",
          requestId,
        });
      }
      return parsed.data;
    }

    hooks?.onStreaming?.();
    if (!res.body) {
      throw new ApiClientError({ status: res.status, code: "bad_response", message: "The server stream was empty.", requestId });
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let eventName = "";

    const handleEvent = (dataText: string): TurnResponse | null => {
      let payload: unknown;
      try {
        payload = JSON.parse(dataText) as unknown;
      } catch {
        return null;
      }
      if (eventName === "stage") {
        const obj = typeof payload === "object" && payload !== null ? payload as Record<string, unknown> : {};
        const stage = TurnStageSchema.safeParse(obj.stage);
        if (stage.success) hooks?.onStage?.(stage.data);
        return null;
      }
      if (eventName === "result" || eventName === "done") {
        const result = TurnResponseSchema.safeParse(payload);
        return result.success ? result.data : null;
      }
      if (eventName === "error") {
        const errParsed = ErrorResponseSchema.safeParse(payload);
        if (errParsed.success) {
          throw new ApiClientError({
            status: 502,
            code: errParsed.data.error.code,
            message: errParsed.data.error.message,
            requestId: errParsed.data.error.requestId,
          });
        }
        throw new ApiClientError({
          status: 502,
          code: "stream_error",
          message: "Something went wrong while sparring.",
          requestId,
        });
      }
      return null;
    };

    try {
      let chunk = await reader.read();
      while (!chunk.done) {
        buffer += decoder.decode(chunk.value, { stream: true });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          if (line.startsWith("event:")) {
            eventName = line.slice(6).trim();
          } else if (line.startsWith("data:")) {
            const result = handleEvent(line.slice(5).trim());
            if (result) return result;
          } else if (line === "") {
            eventName = "";
          }
        }
        chunk = await reader.read();
      }
      if (buffer.startsWith("data:")) {
        const result = handleEvent(buffer.slice(5).trim());
        if (result) return result;
      }
    } finally {
      reader.releaseLock();
    }

    throw new ApiClientError({
      status: res.status,
      code: "bad_response",
      message: "The server stream ended without a result.",
      requestId,
    });
  } finally {
    clearTimeout(timer);
  }
}

export async function startRound(input: StartRoundRequest): Promise<StartRoundResponse> {
  return postJson<StartRoundResponse>("/api/start", input, StartRoundResponseSchema);
}

export async function fetchHint(input: HintRequest): Promise<HintResponse> {
  return postJson<HintResponse>("/api/hint", input, HintResponseSchema);
}

export async function sendAudio(input: {
  languageCode: string;
  mimeType: string;
  audioBase64: string;
  sttMode?: SttMode;
}): Promise<TranscribeResponse> {
  return postJson<TranscribeResponse>("/api/transcribe", input, TranscribeResponseSchema);
}

export async function parseDocumentPdf(input: {
  languageCode: string;
  pdfBase64?: string;
  jobId?: string;
}): Promise<DocumentResponse> {
  return postJson<DocumentResponse>("/api/document", input, DocumentResponseSchema);
}

export interface SarvamHealthInfo {
  chatModel: string;
  chatEndpoint: string;
  sttModel: string;
  ttsModel: string;
  tokenFactory: boolean;
  prism: boolean;
  dictate: boolean;
  translate: boolean;
  documentAi: boolean;
  contentStudio: boolean;
  voiceAgentsConfigured: boolean;
}

export async function fetchHealth(): Promise<SarvamHealthInfo | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => { controller.abort(); }, 8_000);
  try {
    const res = await fetch("/api/health", {
      method: "GET",
      credentials: "same-origin",
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data: unknown = await res.json().catch(() => null);
    if (typeof data !== "object" || data === null || !("sarvam" in data)) return null;
    const sarvam = (data as { sarvam?: unknown }).sarvam;
    if (typeof sarvam !== "object" || sarvam === null) return null;
    const s = sarvam as Record<string, unknown>;
    if (
      typeof s.chatModel !== "string" ||
      typeof s.chatEndpoint !== "string" ||
      typeof s.sttModel !== "string" ||
      typeof s.ttsModel !== "string" ||
      typeof s.tokenFactory !== "boolean" ||
      typeof s.prism !== "boolean" ||
      typeof s.dictate !== "boolean" ||
      typeof s.translate !== "boolean" ||
      typeof s.documentAi !== "boolean" ||
      typeof s.contentStudio !== "boolean" ||
      typeof s.voiceAgentsConfigured !== "boolean"
    ) {
      return null;
    }
    return {
      chatModel: s.chatModel,
      chatEndpoint: s.chatEndpoint,
      sttModel: s.sttModel,
      ttsModel: s.ttsModel,
      tokenFactory: s.tokenFactory,
      prism: s.prism,
      dictate: s.dictate,
      translate: s.translate,
      documentAi: s.documentAi,
      contentStudio: s.contentStudio,
      voiceAgentsConfigured: s.voiceAgentsConfigured,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function resetSession(): Promise<void> {
  await postJson("/api/reset", {}, ResetResponseSchema);
}
