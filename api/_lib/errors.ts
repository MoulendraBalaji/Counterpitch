export type ErrorCode =
  | "bad_request"
  | "unauthorized"
  | "forbidden"
  | "method_not_allowed"
  | "not_found"
  | "conflict"
  | "payload_too_large"
  | "unsupported_media_type"
  | "rate_limited"
  | "spend_limit"
  | "service_unavailable"
  | "upstream_timeout"
  | "upstream_error"
  | "internal_error";

export interface SafeErrorBody {
  error: {
    code: ErrorCode;
    message: string;
    requestId: string;
  };
}

export class AppError extends Error {
  public readonly code: ErrorCode;
  public readonly status: number;
  public readonly expose: boolean;
  public readonly causeValue?: unknown;
  public retryAfterSec?: number;

  constructor(opts: {
    code: ErrorCode;
    status: number;
    message: string;
    expose?: boolean;
    retryAfterSec?: number;
    cause?: unknown;
  }) {
    super(opts.message);
    this.name = "AppError";
    this.code = opts.code;
    this.status = opts.status;
    this.expose = opts.expose ?? true;
    this.causeValue = opts.cause;
    this.retryAfterSec = opts.retryAfterSec;
  }
}

export function toSafeError(err: unknown, requestId: string): { status: number; body: SafeErrorBody; retryAfterSec?: number } {
  if (err instanceof AppError) {
    return {
      status: err.status,
      retryAfterSec: err.retryAfterSec,
      body: {
        error: {
          code: err.code,
          message: err.expose ? err.message : "Something went wrong.",
          requestId,
        },
      },
    };
  }
  // Database unavailable / infra errors: fail closed without leaking details.
  if (err instanceof Error && err.name === "StoreUnavailableError") {
    return {
      status: 503,
      body: {
        error: {
          code: "service_unavailable",
          message: "Service temporarily unavailable. Please try again.",
          requestId,
        },
      },
    };
  }
  // Never leak internal details.
  return {
    status: 500,
    body: {
      error: {
        code: "internal_error",
        message: "Something went wrong.",
        requestId,
      },
    },
  };
}
