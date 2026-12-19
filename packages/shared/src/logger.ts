import pino, { type Logger, type LoggerOptions } from 'pino';

/**
 * Redaction is centralised here so a token cannot reach a log line by accident:
 * the paths cover our own field names, HTTP headers and TikTok's payload keys.
 */
export const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-api-key"]',
  'res.headers["set-cookie"]',
  'authorization',
  'password',
  'secret',
  'client_secret',
  'app_secret',
  'access_token',
  'refresh_token',
  'accessToken',
  'refreshToken',
  'token',
  'ciphertext',
  '*.access_token',
  '*.refresh_token',
  '*.token',
  '*.secret',
  '*.ciphertext',
  'data.access_token',
  'data.refresh_token',
];

export interface LoggerConfig {
  service: string;
  level?: string;
  pretty?: boolean;
}

export function createLogger({ service, level = 'info', pretty = false }: LoggerConfig): Logger {
  const options: LoggerOptions = {
    level,
    base: { service },
    redact: { paths: REDACT_PATHS, censor: '[redacted]' },
    timestamp: pino.stdTimeFunctions.isoTime,
    formatters: { level: (label) => ({ level: label }) },
  };
  if (pretty) {
    return pino({
      ...options,
      transport: { target: 'pino-pretty', options: { colorize: true, translateTime: 'SYS:standard' } },
    });
  }
  return pino(options);
}

export type { Logger };
