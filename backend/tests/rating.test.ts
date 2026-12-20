import { describe, expect, it } from 'vitest';
import { calculateCompositeScore, getRatingTier } from '../src/services/rating.service';

describe('existing composite ratings', () => {
  it('uses the baseline when no platform ratings are available', () => {
    expect(calculateCompositeScore()).toBe(1200);
  });
  it('normalizes weights when only some platforms have ratings', () => {
    expect(calculateCompositeScore(2000, 0, 0)).toBe(2000);
  });
  it('classifies rating thresholds', () => {
    expect(getRatingTier(2100)).toBe('Grandmaster');
    expect(getRatingTier(1199)).toBe('Novice');
  });
});
