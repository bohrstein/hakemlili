import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { insideRepository } from '../cli';

describe('insideRepository', () => {
  it('tells a file inside the tree from one outside it, also through a link', () => {
    const root = mkdtempSync(join(tmpdir(), 'timing-'));
    const repo = join(root, 'repo');
    mkdirSync(join(repo, 'docs'), { recursive: true });
    writeFileSync(join(repo, 'docs', 'reviews.json'), '[]');
    writeFileSync(join(root, 'reviews.json'), '[]');
    writeFileSync(join(repo, '..reviews.json'), '[]');
    symlinkSync(join(repo, 'docs', 'reviews.json'), join(root, 'link.json'));

    expect(insideRepository(join(repo, 'docs', 'reviews.json'), repo)).toBe(true);
    expect(insideRepository(join(root, 'link.json'), repo)).toBe(true);
    expect(insideRepository(join(root, 'reviews.json'), repo)).toBe(false);
    // A name that starts with two dots is still inside.
    expect(insideRepository(join(repo, '..reviews.json'), repo)).toBe(true);
  });
});
