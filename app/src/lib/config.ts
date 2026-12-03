/**
 * Public app configuration. Values come from EXPO_PUBLIC_* variables, which are embedded in the
 * app bundle and are therefore NOT secret. The Anthropic API key lives only on the server.
 */
export const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:8787').replace(/\/+$/, '');
export const APP_TOKEN = process.env.EXPO_PUBLIC_APP_TOKEN ?? '';

/** Client-side limits; the server enforces its own (see GET /health). Keep in sync with server defaults. */
export const LIMITS = {
  maxFiles: 10,
  maxFileBytes: 25 * 1024 * 1024,
  maxTotalBytes: 60 * 1024 * 1024,
};
