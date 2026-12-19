import { describe, expect, it } from 'vitest';
import { niceAxis, tickLabel } from '../lib/axis';

describe('niceAxis', () => {
  it('rounds counts up to whole steps', () => {
    expect(niceAxis(1)).toEqual({ max: 1, ticks: [0, 1] });
    expect(niceAxis(7)).toEqual({ max: 10, ticks: [0, 5, 10] });
    expect(niceAxis(12)).toEqual({ max: 15, ticks: [0, 5, 10, 15] });
    expect(niceAxis(4)).toEqual({ max: 4, ticks: [0, 2, 4] });
  });
  it('uses clock steps for minutes', () => {
    expect(niceAxis(90, true)).toEqual({ max: 90, ticks: [0, 30, 60, 90] });
    expect(niceAxis(500, true)).toEqual({ max: 540, ticks: [0, 180, 360, 540] });
  });
  it('has an axis even with nothing logged', () => {
    expect(niceAxis(0)).toEqual({ max: 1, ticks: [0, 1] });
  });
  it('labels minutes and hours', () => {
    expect(tickLabel(30, true)).toBe('30 min');
    expect(tickLabel(90, true)).toBe('1,5 h');
    expect(tickLabel(120, true)).toBe('2 h');
    expect(tickLabel(15, false)).toBe('15');
  });
});
