/** Focus-point tags: lower case, single spaces, short, so the same idea groups under one tag. */
export function normalizeTag(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').toLowerCase().slice(0, 60);
}

export function addTag(tags: string[], raw: string): string[] {
  const tag = normalizeTag(raw);
  return tag && !tags.includes(tag) ? [...tags, tag] : tags;
}

/** Tags already in use that start with (then contain) what is typed, most used first, without the ones already taken. */
export function suggest(all: { tag: string; uses: number }[], typed: string, taken: string[], limit = 6): string[] {
  const q = normalizeTag(typed);
  const free = all.filter((s) => !taken.includes(s.tag));
  if (!q) return free.slice(0, limit).map((s) => s.tag);
  const starts = free.filter((s) => s.tag.startsWith(q));
  const contains = free.filter((s) => !s.tag.startsWith(q) && s.tag.includes(q));
  return [...starts, ...contains].slice(0, limit).map((s) => s.tag);
}
