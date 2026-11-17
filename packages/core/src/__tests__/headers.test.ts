import { describe, expect, it } from 'vitest';
import { contentSecurityPolicy, securityHeaders } from '../headers';

const NONCE = 'c29tZS1yYW5kb20tbm9uY2U=';
const directive = (policy: string, name: string) => policy.split('; ').find((part) => part.startsWith(`${name} `))?.slice(name.length + 1);

describe('contentSecurityPolicy', () => {
  it('starts from nothing and lets nobody frame the page', () => {
    const policy = contentSecurityPolicy();
    expect(directive(policy, 'default-src')).toBe("'self'");
    expect(directive(policy, 'frame-ancestors')).toBe("'none'");
    expect(directive(policy, 'object-src')).toBe("'none'");
    expect(directive(policy, 'base-uri')).toBe("'self'");
    expect(directive(policy, 'form-action')).toBe("'self'");
    expect(directive(policy, 'frame-src')).toBe("'none'");
  });

  it('runs scripts only with the nonce of this response, and what such a script loads', () => {
    expect(directive(contentSecurityPolicy({ nonce: NONCE }), 'script-src')).toBe(`'self' 'nonce-${NONCE}' 'strict-dynamic'`);
  });

  it('never allows inline scripts or eval in production', () => {
    const scripts = directive(contentSecurityPolicy({ nonce: NONCE, scripts: ['https://challenges.cloudflare.com'] }), 'script-src') ?? '';
    expect(scripts).not.toContain('unsafe-inline');
    expect(scripts).not.toContain('unsafe-eval');
  });

  it('gives the development server eval and a websocket, and nothing else', () => {
    const prod = contentSecurityPolicy({ nonce: NONCE });
    const dev = contentSecurityPolicy({ nonce: NONCE, development: true });
    expect(directive(dev, 'script-src')).toBe(`${directive(prod, 'script-src')} 'unsafe-eval'`);
    expect(directive(dev, 'connect-src')).toBe(`${directive(prod, 'connect-src')} ws:`);
    expect(dev.replace(" 'unsafe-eval'", '').replace(' ws:', '')).toBe(prod);
  });

  it('names the origins the page may call, frame and show media from', () => {
    const policy = contentSecurityPolicy({
      connect: ['https://abc.supabase.co'],
      frames: ['https://challenges.cloudflare.com'],
      scripts: ['https://challenges.cloudflare.com'],
      media: ['https://example-bucket.s3.eu-central-1.amazonaws.com'],
    });
    expect(directive(policy, 'connect-src')).toBe("'self' https://abc.supabase.co");
    expect(directive(policy, 'frame-src')).toBe('https://challenges.cloudflare.com');
    expect(directive(policy, 'script-src')).toBe("'self' https://challenges.cloudflare.com");
    expect(directive(policy, 'img-src')).toBe("'self' data: blob: https://example-bucket.s3.eu-central-1.amazonaws.com");
    expect(directive(policy, 'media-src')).toBe("'self' blob: https://example-bucket.s3.eu-central-1.amazonaws.com");
  });

  it('allows one leading wildcard label, for the buckets of every organization', () => {
    const policy = contentSecurityPolicy({ media: ['https://*.amazonaws.com'] });
    expect(directive(policy, 'img-src')).toBe("'self' data: blob: https://*.amazonaws.com");
    expect(directive(policy, 'media-src')).toBe("'self' blob: https://*.amazonaws.com");
  });

  it('refuses a source that is not a bare origin, so a setting cannot add a directive', () => {
    for (const bad of ['https://a.example.com; script-src *', 'https://a.example.com/path', "'unsafe-inline'", '*', 'https://*', 'https://a.*.com', 'https://**.example.com', 'https://a.example.com https://b.example.com', '']) {
      expect(() => contentSecurityPolicy({ connect: [bad] })).toThrow(RangeError);
      expect(() => contentSecurityPolicy({ scripts: [bad] })).toThrow(RangeError);
    }
  });

  it('refuses a nonce that could break out of its quotes', () => {
    for (const bad of ["abc' 'unsafe-inline", 'short', 'has space in it 12345']) expect(() => contentSecurityPolicy({ nonce: bad })).toThrow(RangeError);
  });
});

describe('securityHeaders', () => {
  it('sends the same set on every response', () => {
    const headers = securityHeaders({ nonce: NONCE });
    expect(headers['Referrer-Policy']).toBe('no-referrer');
    expect(headers['X-Content-Type-Options']).toBe('nosniff');
    expect(headers['X-Frame-Options']).toBe('DENY');
    expect(headers['Content-Security-Policy']).toContain("frame-ancestors 'none'");
    expect(headers['Permissions-Policy']).toContain('camera=()');
  });

  it('asks for https for two years only when the page was served over https', () => {
    expect(securityHeaders()['Strict-Transport-Security']).toBeUndefined();
    expect(securityHeaders({ https: true })['Strict-Transport-Security']).toBe('max-age=63072000; includeSubDomains');
  });

  it('keeps a share page out of caches and search engines', () => {
    expect(securityHeaders()['Cache-Control']).toBeUndefined();
    expect(securityHeaders({ share: true })).toMatchObject({ 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex' });
  });
});
