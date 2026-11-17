/**
 * One line per event, for the server log. Fields are short words, codes and ids only: a value that looks like an
 * address, names an AWS host or carries a query is dropped, so a signed link cannot reach a log by accident (AGENTS.md, hard rule 3).
 */
export type LogFields = Record<string, string | number | boolean | null | undefined>;

const UNSAFE = /[?&=]|:\/\/|amz|amazonaws|goog|googleapis/i;

export function logEvent(event: string, fields: LogFields = {}, write: (line: string) => void = (line) => console.error(line)): void {
  const safe: Record<string, string | number | boolean | null> = {};
  for (const [name, value] of Object.entries(fields)) {
    if (value === undefined) continue;
    safe[name] = typeof value === 'string' && (UNSAFE.test(value) || value.length > 200) ? '[dropped]' : value;
  }
  write(JSON.stringify({ event, ...safe }));
}
