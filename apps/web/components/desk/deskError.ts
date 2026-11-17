import { DbError } from '@hakemli/db';

/** The refusals the desk says in its own words (`deskBoard.errors`); anything else is "no connection". */
export type DeskErrorCode = 'in_use' | 'invalid' | 'forbidden' | 'not_found' | 'unavailable';

export function deskError(error: unknown): DeskErrorCode {
  if (!(error instanceof DbError)) return 'unavailable';
  return error.code === 'in_use' || error.code === 'invalid' || error.code === 'forbidden' || error.code === 'not_found' ? error.code : 'unavailable';
}
