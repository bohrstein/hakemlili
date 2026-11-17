/**
 * Checks over message catalogs. Every UI string lives in a catalog, once per locale; a test in each app runs
 * `compareCatalogs` so a key added to one language and forgotten in the other fails the gate
 * (docs/engineering/conventions.md, "Text and i18n").
 */
export type Catalog = { readonly [key: string]: string | Catalog };

/** Every message as `[dotted.key, text]`, sorted by key. */
export function catalogEntries(catalog: Catalog, prefix = ''): [string, string][] {
  const entries: [string, string][] = [];
  for (const [name, value] of Object.entries(catalog)) {
    const key = prefix ? `${prefix}.${name}` : name;
    if (typeof value === 'string') entries.push([key, value]);
    else entries.push(...catalogEntries(value, key));
  }
  return entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

export function catalogKeys(catalog: Catalog): string[] {
  return catalogEntries(catalog).map(([key]) => key);
}

/**
 * What a message expects from its caller: ICU arguments by name (`{count, plural, ...}` gives `count`) and rich-text
 * tags as `<name>`. Sorted, each once. Text in ICU quotes (`'{'`) is not an argument.
 */
export function messageArguments(message: string): string[] {
  const found = new Set<string>();
  // Even depth is message text, where `{` opens an argument; odd depth is inside an argument, where `{` opens a branch.
  let depth = 0;
  for (let i = 0; i < message.length; i += 1) {
    const char = message[i];
    if (char === "'") {
      const next = message[i + 1];
      if (next === "'") {
        i += 1;
      } else if (next === '{' || next === '}') {
        const close = message.indexOf("'", i + 2);
        i = close === -1 ? message.length : close;
      }
    } else if (char === '{') {
      if (depth % 2 === 0) {
        const rest = message.slice(i + 1);
        const name = rest.slice(0, rest.search(/[,}]|$/)).trim();
        if (name) found.add(name);
      }
      depth += 1;
    } else if (char === '}') {
      depth = Math.max(0, depth - 1);
    } else if (char === '<' && depth % 2 === 0) {
      const tag = /^<([A-Za-z][A-Za-z0-9]*)\s*\/?>/.exec(message.slice(i));
      if (tag) found.add(`<${tag[1]}>`);
    }
  }
  return [...found].sort();
}

/**
 * Problems between catalogs of the same app, one sentence each; an empty list means they agree. The first catalog is
 * the reference: every other one must have the same keys, a text for each, and the same arguments per message.
 */
export function compareCatalogs(catalogs: Readonly<Record<string, Catalog>>): string[] {
  const problems: string[] = [];
  const [reference, ...others] = Object.entries(catalogs);
  if (!reference) return problems;
  const [referenceName, referenceCatalog] = reference;
  const base = new Map(catalogEntries(referenceCatalog));

  for (const [key, text] of base) if (text.trim() === '') problems.push(`${referenceName}: "${key}" is empty`);

  for (const [name, catalog] of others) {
    const own = new Map(catalogEntries(catalog));
    for (const key of base.keys()) if (!own.has(key)) problems.push(`${name}: "${key}" is missing`);
    for (const [key, text] of own) {
      const original = base.get(key);
      if (original === undefined) {
        problems.push(`${referenceName}: "${key}" is missing`);
        continue;
      }
      if (text.trim() === '') problems.push(`${name}: "${key}" is empty`);
      const wanted = messageArguments(original).join(', ');
      const given = messageArguments(text).join(', ');
      if (wanted !== given) problems.push(`"${key}" takes different arguments: ${referenceName} (${wanted}), ${name} (${given})`);
    }
  }
  return problems;
}
