import type { VercelRequest } from "./vercel-types.ts";

/** Narrow untyped Vercel request fields once, so downstream modules stay type-safe. */
export function readHeader(req: VercelRequest, name: string): string | undefined {
  const raw: unknown = req.headers[name.toLowerCase()];
  if (typeof raw === "string") return raw;
  if (Array.isArray(raw) && typeof raw[0] === "string") return raw[0];
  return undefined;
}

export function readQuery(req: VercelRequest): Record<string, unknown> {
  const raw: unknown = req.query;
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }
  return {};
}

export function readRawBody(req: VercelRequest): unknown {
  const raw: unknown = req.body;
  return raw === undefined ? null : raw;
}

