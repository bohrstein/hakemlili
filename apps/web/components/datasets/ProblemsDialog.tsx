'use client';

import { useQuery } from '@tanstack/react-query';
import { useFormatter, useTranslations } from 'next-intl';
import { PROBLEM_CODES } from '@hakemli/core';
import { listImportProblems } from '@hakemli/db';
import { Dialog, SkeletonText, TBody, TD, TH, THead, TR, Table } from '@hakemli/ui';
import { browserSupabase } from '@/lib/supabase/browser';

// Two codes only the database gives: a value that does not fit its field, and an address no connection covers (D-040).
type Code = (typeof PROBLEM_CODES)[number] | 'type_mismatch' | 'no_source';
const KNOWN = new Set<string>([...PROBLEM_CODES, 'type_mismatch', 'no_source']);

/** The lines an import rejected or kept with a mismatch, by manifest line number. Open while `importId` is set. */
export function ProblemsDialog({ importId, label, onClose }: { importId: string | null; label: string; onClose: () => void }) {
  const t = useTranslations('datasets.problems');
  const tCommon = useTranslations('common');
  const tError = useTranslations('errors');
  const format = useFormatter();
  const problems = useQuery({
    queryKey: ['import-problems', importId],
    queryFn: () => listImportProblems(browserSupabase(), importId as string),
    enabled: importId !== null,
  });

  return (
    <Dialog open={importId !== null} onClose={onClose} title={t('title', { label })} description={t('description')} closeLabel={tCommon('close')} className="w-[min(42rem,calc(100vw-2rem))]">
      {problems.isPending ? (
        <SkeletonText lines={4} />
      ) : problems.isError ? (
        <p role="alert" className="text-sm text-bad">
          {tError('unavailable')}
        </p>
      ) : problems.data.length === 0 ? (
        <p className="text-sm text-muted">{t('empty')}</p>
      ) : (
        <div className="max-h-[60dvh] overflow-y-auto">
          <Table label={t('label')}>
            <THead>
              <TR>
                <TH numeric>{t('line')}</TH>
                <TH>{t('problem')}</TH>
                <TH>{t('at')}</TH>
              </TR>
            </THead>
            <TBody>
              {problems.data.map((problem, index) => (
                <TR key={`${problem.line}-${index}`}>
                  <TD numeric>{format.number(problem.line)}</TD>
                  <TD>{KNOWN.has(problem.code) ? t(`codes.${problem.code as Code}`) : problem.code}</TD>
                  <TD className="font-mono text-[0.8125rem] text-muted">{problem.at ?? ''}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </div>
      )}
    </Dialog>
  );
}
