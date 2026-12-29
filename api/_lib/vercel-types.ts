import type { IncomingHttpHeaders } from "node:http";

/** Minimal contract for Vercel Node serverless function request/response objects. */
export interface VercelRequest {
  method?: string;
  url?: string;
  headers: IncomingHttpHeaders;
  body?: unknown;
  query: Record<string, string | string[]>;
  on(event: "data", listener: (chunk: Buffer) => void): this;
  on(event: "end", listener: () => void): this;
  on(event: "error", listener: (err: Error) => void): this;
  destroy(): void;
}

export interface VercelResponse {
  status(code: number): VercelResponse;
  setHeader(name: string, value: string | number | readonly string[]): VercelResponse;
  getHeader(name: string): string | number | readonly string[] | undefined;
  write?(chunk: string): boolean;
  flushHeaders?(): void;
  end(chunk?: string): VercelResponse;
}
