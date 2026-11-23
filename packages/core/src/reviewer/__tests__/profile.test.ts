import { describe, expect, it } from 'vitest';
import { AGE_BANDS, EDUCATION_LEVELS, GENDERS, OCCUPATIONS, PROVINCES, PROVINCE_CODES, ageBand, birthYearRange, profileSchema, provinceName } from '../profile';

const AT = new Date('2026-11-24T10:00:00Z');
const VALID = { birthYear: 1990, gender: 'female', city: '35', education: 'bachelor', occupation: 'design' } as const;

describe('the provinces', () => {
  it('are the 81 plate codes, each once, in order', () => {
    expect(PROVINCES).toHaveLength(81);
    expect(PROVINCE_CODES).toEqual(Array.from({ length: 81 }, (_, i) => String(i + 1).padStart(2, '0')));
    expect(new Set(PROVINCES.map(([, name]) => name)).size).toBe(81);
  });

  it('are named by their code, and a code that is none has no name', () => {
    expect(provinceName('35')).toBe('İzmir');
    expect(provinceName('06')).toBe('Ankara');
    expect(provinceName('34')).toBe('İstanbul');
    expect(provinceName('82')).toBeNull();
    expect(provinceName('6')).toBeNull();
  });
});

describe('ageBand', () => {
  it('puts an age in its range, counting years as the birth year allows', () => {
    expect(ageBand(2008, AT)).toBe('18-24');
    expect(ageBand(2002, AT)).toBe('18-24');
    expect(ageBand(2001, AT)).toBe('25-34');
    expect(ageBand(1992, AT)).toBe('25-34');
    expect(ageBand(1991, AT)).toBe('35-44');
    expect(ageBand(1972, AT)).toBe('45-54');
    expect(ageBand(1962, AT)).toBe('55-64');
    expect(ageBand(1961, AT)).toBe('65+');
    expect(ageBand(1926, AT)).toBe('65+');
  });

  it('has no range for someone under eighteen, or for a year that is no year', () => {
    expect(ageBand(2009, AT)).toBeNull();
    expect(ageBand(1990.5, AT)).toBeNull();
  });

  it('moves with the date it is asked at: the same person is older a year later', () => {
    expect(ageBand(2002, new Date('2027-01-01T00:00:00Z'))).toBe('25-34');
  });

  it('names six ranges, each reached by some age', () => {
    const reached = new Set(Array.from({ length: 83 }, (_, i) => ageBand(2008 - i, AT)));
    expect([...reached].sort()).toEqual([...AGE_BANDS].sort());
  });
});

describe('profileSchema', () => {
  it('takes a whole profile', () => {
    expect(profileSchema(AT).parse(VALID)).toEqual(VALID);
  });

  it('allows the birth years of an adult up to a hundred, at the time asked', () => {
    expect(birthYearRange(AT)).toEqual({ min: 1926, max: 2008 });
    expect(profileSchema(AT).safeParse({ ...VALID, birthYear: 2008 }).success).toBe(true);
    expect(profileSchema(AT).safeParse({ ...VALID, birthYear: 2009 }).success).toBe(false);
    expect(profileSchema(AT).safeParse({ ...VALID, birthYear: 1925 }).success).toBe(false);
    expect(profileSchema(AT).safeParse({ ...VALID, birthYear: 1990.5 }).success).toBe(false);
  });

  it('refuses a code outside each list, a missing field and an unknown key', () => {
    const schema = profileSchema(AT);
    expect(schema.safeParse({ ...VALID, gender: 'unknown' }).success).toBe(false);
    expect(schema.safeParse({ ...VALID, city: '82' }).success).toBe(false);
    expect(schema.safeParse({ ...VALID, education: 'phd' }).success).toBe(false);
    expect(schema.safeParse({ ...VALID, occupation: 'astronaut' }).success).toBe(false);
    const partial: Record<string, unknown> = { ...VALID };
    delete partial.occupation;
    expect(schema.safeParse(partial).success).toBe(false);
    expect(schema.safeParse({ ...VALID, name: 'Ayşe' }).success).toBe(false);
  });

  it('knows four genders, seven levels of education and fourteen occupations', () => {
    expect(GENDERS).toHaveLength(4);
    expect(EDUCATION_LEVELS).toHaveLength(7);
    expect(OCCUPATIONS).toHaveLength(14);
  });
});
