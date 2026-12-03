import { describe, expect, it } from 'vitest';
import { GRADE_SCALES, depthInstructions, resolveTarget, tierFromPercent, MASTERY_TIERS } from '../../shared/grading';

describe('resolveTarget', () => {
  it('maps grades from different scales onto mastery tiers', () => {
    expect(resolveTarget({ scaleId: 'school-1-5', value: '5' }).tier).toBe('excellent');
    expect(resolveTarget({ scaleId: 'school-1-5', value: '2' }).tier).toBe('pass');
    expect(resolveTarget({ scaleId: 'uni-6-10', value: '8' }).tier).toBe('good');
    expect(resolveTarget({ scaleId: 'letter-a-f', value: 'a' })).toMatchObject({ value: 'A', tier: 'excellent' });
    // German scale is inverted: 1 is best
    expect(resolveTarget({ scaleId: 'de-1-6', value: '1' }).tier).toBe('excellent');
    expect(resolveTarget({ scaleId: 'de-1-6', value: '4' }).tier).toBe('pass');
    expect(resolveTarget({ scaleId: 'uk-classes', value: '2:1' }).tier).toBe('very_good');
  });

  it('accepts percentages with comma or % sign and validates range', () => {
    expect(resolveTarget({ scaleId: 'percent', value: '85,5%' })).toMatchObject({ value: '85.5', tier: 'very_good' });
    expect(() => resolveTarget({ scaleId: 'percent', value: '120' })).toThrow(/0 do 100/);
    expect(() => resolveTarget({ scaleId: 'percent', value: 'abc' })).toThrow();
  });

  it('requires an explicit depth for custom scales', () => {
    expect(() => resolveTarget({ scaleId: 'custom', value: 'magna cum laude' })).toThrow(/dubinu/);
    expect(resolveTarget({ scaleId: 'custom', value: 'magna cum laude', tier: 'very_good' })).toMatchObject({ label: 'magna cum laude', tier: 'very_good' });
  });

  it('rejects unknown scales, empty values and grades not on the scale', () => {
    expect(() => resolveTarget({ scaleId: 'nope', value: '5' })).toThrow(/Nepoznat/);
    expect(() => resolveTarget({ scaleId: 'school-1-5', value: ' ' })).toThrow(/Odaberi/);
    expect(() => resolveTarget({ scaleId: 'school-1-5', value: '7' })).toThrow(/ne postoji/);
  });
});

describe('tiers', () => {
  it('percentage thresholds are monotonic', () => {
    const order = [0, 59, 60, 70, 80, 90, 100].map(tierFromPercent).map((t) => MASTERY_TIERS.indexOf(t));
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });
  it('every tier has depth instructions and every scale option has a valid tier', () => {
    for (const t of MASTERY_TIERS) expect(depthInstructions(t).length).toBeGreaterThan(40);
    for (const s of GRADE_SCALES) for (const o of s.options) expect(MASTERY_TIERS).toContain(o.tier);
  });
});
