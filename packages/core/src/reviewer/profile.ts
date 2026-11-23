/**
 * A reviewer's profile (D-046, docs/architecture/security.md, "Personal data"): self-declared, used only in aggregate,
 * never shown below five people. Codes here; the words for them are in each app's catalog, except the provinces, whose
 * names are proper nouns and the same in every language. The database checks the same codes (`0021_profiles.sql`) and
 * a test keeps the two lists equal.
 */
import { z } from 'zod';

export const GENDERS = ['female', 'male', 'other', 'undisclosed'] as const;
export type Gender = (typeof GENDERS)[number];

export const EDUCATION_LEVELS = ['primary', 'middle', 'high_school', 'associate', 'bachelor', 'master', 'doctorate'] as const;
export type EducationLevel = (typeof EDUCATION_LEVELS)[number];

export const OCCUPATIONS = [
  'student',
  'technology',
  'design',
  'marketing_media',
  'education',
  'health',
  'finance',
  'public_sector',
  'sales_service',
  'manufacturing',
  'self_employed',
  'retired',
  'not_working',
  'other',
] as const;
export type Occupation = (typeof OCCUPATIONS)[number];

/** Türkiye's 81 provinces by their plate code, the code being what is stored. */
export const PROVINCES = [
  ['01', 'Adana'], ['02', 'Adıyaman'], ['03', 'Afyonkarahisar'], ['04', 'Ağrı'], ['05', 'Amasya'], ['06', 'Ankara'],
  ['07', 'Antalya'], ['08', 'Artvin'], ['09', 'Aydın'], ['10', 'Balıkesir'], ['11', 'Bilecik'], ['12', 'Bingöl'],
  ['13', 'Bitlis'], ['14', 'Bolu'], ['15', 'Burdur'], ['16', 'Bursa'], ['17', 'Çanakkale'], ['18', 'Çankırı'],
  ['19', 'Çorum'], ['20', 'Denizli'], ['21', 'Diyarbakır'], ['22', 'Edirne'], ['23', 'Elazığ'], ['24', 'Erzincan'],
  ['25', 'Erzurum'], ['26', 'Eskişehir'], ['27', 'Gaziantep'], ['28', 'Giresun'], ['29', 'Gümüşhane'], ['30', 'Hakkari'],
  ['31', 'Hatay'], ['32', 'Isparta'], ['33', 'Mersin'], ['34', 'İstanbul'], ['35', 'İzmir'], ['36', 'Kars'],
  ['37', 'Kastamonu'], ['38', 'Kayseri'], ['39', 'Kırklareli'], ['40', 'Kırşehir'], ['41', 'Kocaeli'], ['42', 'Konya'],
  ['43', 'Kütahya'], ['44', 'Malatya'], ['45', 'Manisa'], ['46', 'Kahramanmaraş'], ['47', 'Mardin'], ['48', 'Muğla'],
  ['49', 'Muş'], ['50', 'Nevşehir'], ['51', 'Niğde'], ['52', 'Ordu'], ['53', 'Rize'], ['54', 'Sakarya'],
  ['55', 'Samsun'], ['56', 'Siirt'], ['57', 'Sinop'], ['58', 'Sivas'], ['59', 'Tekirdağ'], ['60', 'Tokat'],
  ['61', 'Trabzon'], ['62', 'Tunceli'], ['63', 'Şanlıurfa'], ['64', 'Uşak'], ['65', 'Van'], ['66', 'Yozgat'],
  ['67', 'Zonguldak'], ['68', 'Aksaray'], ['69', 'Bayburt'], ['70', 'Karaman'], ['71', 'Kırıkkale'], ['72', 'Batman'],
  ['73', 'Şırnak'], ['74', 'Bartın'], ['75', 'Ardahan'], ['76', 'Iğdır'], ['77', 'Yalova'], ['78', 'Karabük'],
  ['79', 'Kilis'], ['80', 'Osmaniye'], ['81', 'Düzce'],
] as const satisfies readonly (readonly [string, string])[];
export type ProvinceCode = (typeof PROVINCES)[number][0];
export const PROVINCE_CODES = PROVINCES.map(([code]) => code) as readonly ProvinceCode[];

/** The name of a province by its code, or null for a code that is none. */
export function provinceName(code: string): string | null {
  return PROVINCES.find(([plate]) => plate === code)?.[1] ?? null;
}

/** A reviewer is an adult: born at least this many years before the year of signing up (D-046). */
export const MIN_AGE = 18;
export const MAX_AGE = 100;

/**
 * The birth years a person may give at `at`. Only the year is asked, so someone born late in the youngest year may be
 * a few months short of eighteen: the reviewer agreement has them declare that they are of age.
 */
export function birthYearRange(at: Date): { min: number; max: number } {
  const year = at.getUTCFullYear();
  return { min: year - MAX_AGE, max: year - MIN_AGE };
}

/** The age ranges results are grouped by. A range is a code; its words are in the catalogs. */
export const AGE_BANDS = ['18-24', '25-34', '35-44', '45-54', '55-64', '65+'] as const;
export type AgeBand = (typeof AGE_BANDS)[number];

/** The age range of someone born in `birthYear`, as of `at`. The age is counted in years, as the year alone allows. */
export function ageBand(birthYear: number, at: Date): AgeBand | null {
  const age = at.getUTCFullYear() - birthYear;
  if (!Number.isInteger(birthYear) || age < MIN_AGE) return null;
  if (age <= 24) return '18-24';
  if (age <= 34) return '25-34';
  if (age <= 44) return '35-44';
  if (age <= 54) return '45-54';
  if (age <= 64) return '55-64';
  return '65+';
}

/** A profile as the reviewer gives it. Every field is required: a profile is whole or it is not given. */
export function profileSchema(at: Date) {
  const { min, max } = birthYearRange(at);
  return z
    .object({
      birthYear: z.number().int().min(min).max(max),
      gender: z.enum(GENDERS),
      city: z.enum(PROVINCE_CODES as unknown as [ProvinceCode, ...ProvinceCode[]]),
      education: z.enum(EDUCATION_LEVELS),
      occupation: z.enum(OCCUPATIONS),
    })
    .strict();
}

export type Profile = z.infer<ReturnType<typeof profileSchema>>;
