import { createHmac, timingSafeEqual } from "node:crypto";

/** Only these diagnostic codes may be logged without exposing raw error details. */
export function safeErrorCode(error: unknown): string {
  if (!error || typeof error !== "object") return "UNKNOWN";
  const details = error as { code?: unknown; message?: unknown };
  const prefix = typeof details.message === "string"
    ? details.message.match(/^([A-Z_]+)(?:\s|:|$)/)?.[1]
    : undefined;
  const allowed = ["MISCONF", "READONLY", "ENOSPC", "ECONNRESET", "ECONNREFUSED", "ETIMEDOUT", "ENOTFOUND", "EAI_AGAIN", "EPIPE"];
  for (const code of [details.code, prefix]) {
    if (typeof code === "string" && allowed.includes(code)) return code;
  }
  return "UNKNOWN";
}

/** Общий секрет для POST /stats без отдельной переменной окружения (тот же BOT_TOKEN у bot и worker). */
export function deriveStatsIngestSecret(botToken: string): string {
  return createHmac("sha256", botToken)
    .update("tiktok-bot:stats-ingest:v1")
    .digest("hex");
}

export function fmtBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024)
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

export function fmtDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  return `${Math.floor(ms / 60_000)}m ${Math.round((ms % 60_000) / 1000)}s`;
}

/** Builds a parameter value for a literal substring search in PostgreSQL LIKE/ILIKE. */
export function toContainsLikePattern(value: string): string {
  const escaped = value.trim().slice(0, 120).replace(/[!%_]/g, "!$&");
  return `%${escaped}%`;
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function parseDashboardBasicAuth(raw: string): {
  username: string;
  password: string;
} {
  const idx = raw.indexOf(":");
  if (idx === -1) return { username: raw, password: "" };
  return { username: raw.slice(0, idx), password: raw.slice(idx + 1) };
}

export function timingSafeEqualUtf8(a: string, b: string): boolean {
  try {
    const ba = Buffer.from(a, "utf8");
    const bb = Buffer.from(b, "utf8");
    if (ba.length !== bb.length) return false;
    return timingSafeEqual(ba, bb);
  } catch {
    return false;
  }
}
