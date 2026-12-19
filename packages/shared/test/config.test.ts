import { describe, expect, it } from 'vitest';
import { loadConfig, redactedConfig } from '../src/config';

describe('config', () => {
  it('fills defaults so a fresh clone boots', () => {
    const env = loadConfig({});
    expect(env.API_PORT).toBe(3000);
    expect(env.PHASE_ONE_READ_ONLY).toBe(true);
    expect(env.DATABASE_URL).toContain('postgres://');
  });

  it('rejects a malformed value with the field name', () => {
    expect(() => loadConfig({ DATABASE_URL: '' })).toThrowError(/DATABASE_URL/);
  });

  it('never leaks a secret when the config is logged', () => {
    const env = loadConfig({
      TIKTOK_ACCESS_TOKEN: 'act.real-token-value',
      TIKTOK_APP_SECRET: 'app-secret-value',
      VAULT_TOKEN: 'hvs.real',
      DATABASE_URL: 'postgres://user:pa55word@db:5432/raqeem',
    });
    const rendered = JSON.stringify(redactedConfig(env));
    expect(rendered).not.toContain('act.real-token-value');
    expect(rendered).not.toContain('app-secret-value');
    expect(rendered).not.toContain('hvs.real');
    expect(rendered).not.toContain('pa55word');
  });
});
