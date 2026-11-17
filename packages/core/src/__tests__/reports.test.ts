import { describe, expect, it } from 'vitest';
import { linkState, REPORT_SLUG, reportMediaKeys, reportSlug, sealBinding } from '../reports';

describe('reportMediaKeys', () => {
  it('finds the keys a report names under the prefix, in its data and in its links, each once, in order', () => {
    const html = `<script>const D = {"videos":{"a":{"key":"exports/batch-1/a.mp4","inputs":[{"s3_key":"exports/library/ref.PNG"}]},
      "b":{"key":"exports/batch-1/a.mp4"}}};</script>
      <img src="https://example-bucket.s3.eu-central-1.amazonaws.com/exports/poster.jpg?X-Amz-Signature=x">
      <video src="/r/token/m/exports/clip-2.webm#t=0.5"></video>`;
    expect(reportMediaKeys(html, 'exports')).toEqual(['exports/batch-1/a.mp4', 'exports/clip-2.webm', 'exports/library/ref.PNG', 'exports/poster.jpg']);
  });

  it('leaves out what is outside the prefix, not media, not a plain key, or longer than its extension', () => {
    const html = `"elsewhere/a.mp4" "exportsx/b.mp4" "exports/c.json" "exports/../d.mp4" "exports//e.mp4" "exports/f.mp4x"
      "exports/g.mp4.json" "exports" "exports/.mp4"`;
    // A key followed by another extension is taken up to its media one: harmless, nothing else is under it.
    expect(reportMediaKeys(html, 'exports')).toEqual(['exports/.mp4', 'exports/g.mp4']);
    expect(reportMediaKeys(html, 'exports/')).toEqual(['exports/.mp4', 'exports/g.mp4']);
    expect(reportMediaKeys(html, '')).toEqual([]);
  });

  it('reads a nested prefix and an audio file', () => {
    expect(reportMediaKeys('"v1/batches/x/voice.mp3" "v1/library/y.png"', 'v1/batches')).toEqual(['v1/batches/x/voice.mp3']);
  });
});

describe('reportSlug', () => {
  it('makes a neutral slug from a Turkish title, within the rules', () => {
    expect(reportSlug('Kasım Değerlendirmesi: İzmir & Şişli')).toBe('kasim-degerlendirmesi-izmir-sisli');
    expect(reportSlug('Ö')).toBe('rapor-o');
    expect(reportSlug('!!!')).toBe('rapor-yeni');
    expect(reportSlug('a'.repeat(39) + ' b')).toBe('a'.repeat(39));
    for (const title of ['Kasım Değerlendirmesi: İzmir & Şişli', 'Ö', '!!!', 'x'.repeat(80), 'çok - kısa']) expect(reportSlug(title)).toMatch(REPORT_SLUG);
  });
});

describe('sealBinding and linkState', () => {
  it('binds a report to its organization and slug', () => {
    expect(sealBinding('org-1', 'eval-kasim')).toBe('org-1/eval-kasim');
  });

  it('says revoked before expired, and expired from the moment of expiry', () => {
    const at = Date.parse('2026-11-15T12:00:00Z');
    expect(linkState({ expiresAt: '2026-11-15T12:00:01Z', revokedAt: null }, at)).toBe('live');
    expect(linkState({ expiresAt: '2026-11-15T12:00:00Z', revokedAt: null }, at)).toBe('expired');
    expect(linkState({ expiresAt: '2026-11-15T11:00:00Z', revokedAt: '2026-11-15T10:00:00Z' }, at)).toBe('revoked');
  });
});
