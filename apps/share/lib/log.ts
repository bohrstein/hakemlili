/**
 * One line per event, for the server log, the same rule as the web app's (apps/web/lib/log.ts): short words, codes and
 * ids only. A link's secret never reaches a log: no field here takes one.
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
