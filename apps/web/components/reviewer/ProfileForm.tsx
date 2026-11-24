'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { EDUCATION_LEVELS, GENDERS, OCCUPATIONS, PROVINCES, birthYearRange, profileSchema, type Profile } from '@hakemli/core';
import { Field, Input, Select } from '@hakemli/ui';

type Draft = { birthYear: string; gender: string; city: string; education: string; occupation: string };
type Problems = Partial<Record<keyof Draft, string>>;

const draftOf = (profile: Profile | null | undefined): Draft => ({
  birthYear: profile ? String(profile.birthYear) : '',
  gender: profile?.gender ?? '',
  city: profile?.city ?? '',
  education: profile?.education ?? '',
  occupation: profile?.occupation ?? '',
});

/**
 * The reviewer's profile as fields (D-046). Five answers, every one required; the codes are core's and so are the
 * rules (`profileSchema`), checked here before the database checks them again. The form has no button of its own: the
 * page that holds it decides what saving means (`id` names the form for that button).
 */
export function ProfileForm({ id, initial, disabled, onValid }: { id: string; initial?: Profile | null; disabled?: boolean; onValid: (profile: Profile) => void }) {
  const t = useTranslations('reviewer');
  const [draft, setDraft] = useState<Draft>(() => draftOf(initial));
  const [problems, setProblems] = useState<Problems>({});
  const range = birthYearRange(new Date());
  const set = (key: keyof Draft) => (value: string) => {
    setDraft((now) => ({ ...now, [key]: value }));
    setProblems((now) => ({ ...now, [key]: undefined }));
  };

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const parsed = profileSchema(new Date()).safeParse({ ...draft, birthYear: draft.birthYear === '' ? undefined : Number(draft.birthYear) });
    if (parsed.success) {
      onValid(parsed.data);
      return;
    }
    const found: Problems = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path[0] as keyof Draft;
      found[key] = key === 'birthYear' ? t('profileForm.problems.birthYear', { min: String(range.min), max: String(range.max) }) : t('profileForm.problems.required');
    }
    setProblems(found);
  }

  const choose = <option value="">{t('profileForm.choose')}</option>;

  return (
    <form id={id} method="post" noValidate onSubmit={submit} className="grid grid-cols-1 gap-5 sm:grid-cols-2">
      <Field label={t('profileForm.birthYear')} hint={t('profileForm.birthYearHint')} error={problems.birthYear}>
        <Input
          inputMode="numeric"
          autoComplete="bday-year"
          maxLength={4}
          value={draft.birthYear}
          disabled={disabled}
          onChange={(event) => set('birthYear')(event.target.value.replace(/\D/g, '').slice(0, 4))}
        />
      </Field>
      <Field label={t('profileForm.gender')} error={problems.gender}>
        <Select value={draft.gender} disabled={disabled} onChange={(event) => set('gender')(event.target.value)}>
          {choose}
          {GENDERS.map((code) => (
            <option key={code} value={code}>
              {t(`genders.${code}`)}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={t('profileForm.city')} error={problems.city}>
        <Select value={draft.city} disabled={disabled} onChange={(event) => set('city')(event.target.value)}>
          {choose}
          {PROVINCES.map(([code, name]) => (
            <option key={code} value={code}>
              {name}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={t('profileForm.education')} error={problems.education}>
        <Select value={draft.education} disabled={disabled} onChange={(event) => set('education')(event.target.value)}>
          {choose}
          {EDUCATION_LEVELS.map((code) => (
            <option key={code} value={code}>
              {t(`education.${code}`)}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={t('profileForm.occupation')} error={problems.occupation} className="sm:col-span-2">
        <Select value={draft.occupation} disabled={disabled} onChange={(event) => set('occupation')(event.target.value)}>
          {choose}
          {OCCUPATIONS.map((code) => (
            <option key={code} value={code}>
              {t(`occupations.${code}`)}
            </option>
          ))}
        </Select>
      </Field>
    </form>
  );
}
