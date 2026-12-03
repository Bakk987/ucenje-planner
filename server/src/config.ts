import 'dotenv/config';

function num(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) throw new Error(`Environment variable ${name} must be a positive number`);
  return n;
}

export interface Config {
  port: number;
  host: string;
  model: string;
  maxFileBytes: number;
  maxTotalBytes: number;
  maxFiles: number;
  appAccessToken: string | null;
  jobTtlMs: number;
  rateLimitPer15Min: number;
  hasApiKey: boolean;
}

export function loadConfig(): Config {
  return {
    port: num('PORT', 8787),
    host: process.env.HOST || '0.0.0.0',
    model: process.env.ANTHROPIC_MODEL || 'claude-opus-5-5',
    maxFileBytes: num('MAX_FILE_MB', 25) * 1024 * 1024,
    maxTotalBytes: num('MAX_TOTAL_MB', 60) * 1024 * 1024,
    maxFiles: num('MAX_FILES', 10),
    appAccessToken: process.env.APP_ACCESS_TOKEN || null,
    jobTtlMs: num('JOB_TTL_MINUTES', 15) * 60 * 1000,
    rateLimitPer15Min: num('RATE_LIMIT_PER_15MIN', 20),
    // The SDK can also authenticate via ANTHROPIC_AUTH_TOKEN or an `ant auth login` profile.
    hasApiKey: Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN),
  };
}
