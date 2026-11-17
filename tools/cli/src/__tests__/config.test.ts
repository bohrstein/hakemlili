import { describe, expect, it } from 'vitest';
import { CONFIG_HELP, apiBase, configFrom } from '../config';

const KEY = `hk_${'ab12'.repeat(16)}`;

describe('apiBase', () => {
  it('takes the app address, with or without the API path, and gives the API path', () => {
    expect(apiBase('https://hakemli.example')).toBe('https://hakemli.example/api/v1');
    expect(apiBase('https://hakemli.example/')).toBe('https://hakemli.example/api/v1');
    expect(apiBase('https://hakemli.example/api/v1/')).toBe('https://hakemli.example/api/v1');
    expect(apiBase('https://hakemli.example:8443/api/v1')).toBe('https://hakemli.example:8443/api/v1');
  });

  it('allows plain http on this machine only', () => {
    for (const local of ['http://localhost:3030', 'http://127.0.0.1:3030', 'http://[::1]:3030']) expect(apiBase(local)).toBe(`${local}/api/v1`);
    expect(apiBase('http://hakemli.example')).toBeNull();
    expect(apiBase('http://localhost.example')).toBeNull();
  });

  it('refuses anything else', () => {
    for (const value of [undefined, '', 'hakemli.example', 'ftp://hakemli.example', 'https://user:pw@hakemli.example', 'https://hakemli.example/other', 'https://hakemli.example/api/v2', 'https://hakemli.example/?x=1', 'https://hakemli.example/#x']) {
      expect(apiBase(value), String(value)).toBeNull();
    }
  });
});

describe('configFrom', () => {
  it('reads the key and the address from the environment', () => {
    expect(configFrom({ HAKEMLI_KEY: ` ${KEY}\n`, HAKEMLI_API: 'https://hakemli.example' })).toEqual({ ok: true, config: { base: 'https://hakemli.example/api/v1', key: KEY } });
  });

  it('names the setting that is missing or wrong', () => {
    expect(configFrom({ HAKEMLI_API: 'https://hakemli.example' })).toEqual({ ok: false, problem: 'no_key' });
    expect(configFrom({ HAKEMLI_KEY: 'hk_live', HAKEMLI_API: 'https://hakemli.example' })).toEqual({ ok: false, problem: 'bad_key' });
    expect(configFrom({ HAKEMLI_KEY: KEY.toUpperCase().replace('HK_', 'hk_'), HAKEMLI_API: 'https://hakemli.example' })).toEqual({ ok: false, problem: 'bad_key' });
    expect(configFrom({ HAKEMLI_KEY: KEY })).toEqual({ ok: false, problem: 'no_api' });
    expect(configFrom({ HAKEMLI_KEY: KEY, HAKEMLI_API: 'http://hakemli.example' })).toEqual({ ok: false, problem: 'bad_api' });
  });

  it('never repeats the key in what it tells a person', () => {
    for (const help of Object.values(CONFIG_HELP)) expect(help).not.toMatch(/hk_[0-9a-f]{8}/);
  });
});
