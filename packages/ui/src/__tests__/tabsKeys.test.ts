import { describe, expect, it } from 'vitest';
import { tabAfterKey } from '../tabsKeys';

const tabs = ['overview', 'answers', 'export'];

describe('tabAfterKey', () => {
  it('steps right and left', () => {
    expect(tabAfterKey(tabs, 'overview', 'ArrowRight')).toBe('answers');
    expect(tabAfterKey(tabs, 'answers', 'ArrowLeft')).toBe('overview');
  });

  it('wraps around at both ends', () => {
    expect(tabAfterKey(tabs, 'export', 'ArrowRight')).toBe('overview');
    expect(tabAfterKey(tabs, 'overview', 'ArrowLeft')).toBe('export');
  });

  it('jumps to the ends with Home and End', () => {
    expect(tabAfterKey(tabs, 'answers', 'Home')).toBe('overview');
    expect(tabAfterKey(tabs, 'answers', 'End')).toBe('export');
  });

  it('leaves every other key to the browser', () => {
    for (const key of ['Enter', ' ', 'Tab', 'ArrowDown', 'ArrowUp', 'a', 'Escape']) expect(tabAfterKey(tabs, 'answers', key)).toBeNull();
  });

  it('starts from an end when the current tab is not in the list', () => {
    expect(tabAfterKey(tabs, 'gone', 'ArrowRight')).toBe('overview');
    expect(tabAfterKey(tabs, 'gone', 'ArrowLeft')).toBe('export');
  });

  it('stays on the only tab and does nothing without tabs', () => {
    expect(tabAfterKey(['only'], 'only', 'ArrowRight')).toBe('only');
    expect(tabAfterKey(['only'], 'only', 'ArrowLeft')).toBe('only');
    expect(tabAfterKey([], 'x', 'ArrowRight')).toBeNull();
  });
});
