import { describe, expect, it } from 'vitest';
import { INVITABLE_ROLES, ROLES, assignableRoles, hasRole, isRole } from '../roles';

describe('roles', () => {
  it('are listed highest first', () => {
    expect(ROLES).toEqual(['owner', 'admin', 'editor', 'viewer']);
  });

  it('knows a role from any other value', () => {
    for (const role of ROLES) expect(isRole(role)).toBe(true);
    for (const value of ['Owner', 'superuser', '', null, undefined, 1]) expect(isRole(value)).toBe(false);
  });

  it.each([
    ['owner', 'viewer', true],
    ['owner', 'owner', true],
    ['admin', 'owner', false],
    ['admin', 'admin', true],
    ['editor', 'admin', false],
    ['editor', 'viewer', true],
    ['viewer', 'editor', false],
    ['viewer', 'viewer', true],
  ] as const)('%s reaches %s: %s', (role, min, expected) => {
    expect(hasRole(role, min)).toBe(expected);
  });

  it('never treats an unknown or missing role as reaching anything', () => {
    for (const role of ['superuser', '', null, undefined]) expect(hasRole(role, 'viewer')).toBe(false);
    expect(hasRole('owner', 'superuser' as never)).toBe(false);
  });
});

describe('assignableRoles', () => {
  it('lets an owner give any role to anyone', () => {
    for (const target of ROLES) expect(assignableRoles('owner', target)).toEqual([...ROLES]);
  });

  it('lets an admin change members below owner, to anything but owner', () => {
    for (const target of ['admin', 'editor', 'viewer'] as const) expect(assignableRoles('admin', target)).toEqual(['admin', 'editor', 'viewer']);
  });

  it('keeps an owner out of an admin\'s reach', () => {
    expect(assignableRoles('admin', 'owner')).toEqual([]);
  });

  it('gives editors, viewers and strangers nothing', () => {
    for (const actor of ['editor', 'viewer', 'nobody', null, undefined]) {
      for (const target of ROLES) expect(assignableRoles(actor, target)).toEqual([]);
    }
  });
});

describe('INVITABLE_ROLES', () => {
  it('never include owner', () => {
    expect(INVITABLE_ROLES).toEqual(['admin', 'editor', 'viewer']);
  });
});
