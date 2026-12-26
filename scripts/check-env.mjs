import { existsSync, readFileSync } from "node:fs";

const required = [
  "SARVAM_API_SUBSCRIPTION_KEY",
  "UPSTASH_REDIS_REST_URL",
  "UPSTASH_REDIS_REST_TOKEN",
  "SESSION_SECRET",
  "APP_ORIGIN",
];

const env = { ...process.env };
if (existsSync(".env")) {
  for (const line of readFileSync(".env", "utf8").split(/\r?\n/)) {
    const match = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
    if (match && !(match[1] in env)) env[match[1]] = match[2].replace(/^["']|["']$/g, "");
  }
}

const missing = required.filter((key) => !env[key]?.trim());
if (missing.length > 0) {
  console.log(`Missing required environment variables (names only): ${missing.join(", ")}`);
  console.log("Set these in .env for local dev and in Vercel project settings for deployment.");
  process.exitCode = 1;
} else {
  console.log("All required environment variables are present (values not printed).");
}
