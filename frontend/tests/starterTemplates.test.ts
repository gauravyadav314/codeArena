import { describe, expect, it } from 'vitest';
import { getStarterCode, SUPPORTED_LANGUAGES } from '../src/utils/starterTemplates';

describe('starter templates', () => {
  it('provides the two sum JavaScript starter', () => {
    expect(getStarterCode('two-sum', 'javascript')).toContain('function twoSum');
  });
  it('uses the supplied starter for an unknown problem', () => {
    expect(getStarterCode('unknown', 'javascript', 'custom starter')).toBe('custom starter');
  });
  it('lists JavaScript as a supported language', () => {
    expect(SUPPORTED_LANGUAGES.some((language) => language.id === 'javascript')).toBe(true);
  });
});
