import { EventEmitter } from "node:events";
import type { IncomingHttpHeaders } from "node:http";
import type { VercelRequest, VercelResponse } from "../../api/_lib/vercel-types.ts";

export interface MockResponse {
  res: VercelResponse;
  statusCode: number;
  headers: Record<string, string>;
  body: string;
}

export function makeRequest(opts: {
  method?: string;
  headers?: IncomingHttpHeaders;
  body?: unknown;
  query?: Record<string, unknown>;
}): VercelRequest {
  const emitter = new EventEmitter();
  const req = emitter as unknown as VercelRequest;
  req.method = opts.method ?? "POST";
  req.headers = opts.headers ?? {};
  req.body = opts.body;
  req.query = (opts.query ?? {}) as VercelRequest["query"];
  req.url = "/api/test";
  return req;
}

export function makeResponse(): MockResponse {
  const headers: Record<string, string> = {};
  const state: MockResponse = {
    res: {} as VercelResponse,
    statusCode: 200,
    headers,
    body: "",
  };
  const res = state.res;
  res.status = (code: number) => {
    state.statusCode = code;
    return res;
  };
  res.setHeader = (name: string, value: string | number | readonly string[]) => {
    headers[name.toLowerCase()] = Array.isArray(value) ? value.join(", ") : String(value);
    return res;
  };
  res.getHeader = (name: string) => headers[name.toLowerCase()];
  res.end = (chunk?: unknown) => {
    state.body = typeof chunk === "string" ? chunk : "";
    return res;
  };
  return state;
}

export function jsonBody(mock: MockResponse): { error?: { code: string; message: string; requestId: string }; [key: string]: unknown } {
  return JSON.parse(mock.body) as { error?: { code: string; message: string; requestId: string }; [key: string]: unknown };
}
