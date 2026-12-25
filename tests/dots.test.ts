import { describe, expect, it } from 'vitest';
import { brailleCells, dotPath, figureParts, glyphCells, gridOrder, litCount, snapRows, SPINNER_FRAMES } from '../src/lib/dots';

describe('figureParts', () => {
  it('draws only the number in dots', () => {
    expect(figureParts('RM 1,240.50')).toEqual([{ text: 'RM ', dots: false }, { text: '1,240.50', dots: true }]);
    expect(figureParts('12 days')).toEqual([{ text: '12', dots: true }, { text: ' days', dots: false }]);
    expect(figureParts('No data')).toEqual([{ text: 'No data', dots: false }]);
  });
  it('keeps a sign with its number and leaves a full stop out of it', () => {
    expect(figureParts('-3.5 kg.')).toEqual([{ text: '-3.5', dots: true }, { text: ' kg.', dots: false }]);
  });
});

describe('glyphCells', () => {
  it('spaces figures by one empty column', () => {
    expect(glyphCells('11').width).toBe(11);
    expect(glyphCells('1.1').width).toBe(13);
    expect(glyphCells('').width).toBe(0);
  });
  it('stands on one line, with only the comma hanging under it', () => {
    expect(Math.max(...glyphCells(',').cells.map(([, y]) => y))).toBe(7);
    for (const [, y] of glyphCells('0123456789.:-+−').cells) expect(y).toBeGreaterThanOrEqual(0), expect(y).toBeLessThan(7);
  });
});

describe('gauges', () => {
  it('never shows a little as nothing or nearly full as full', () => {
    expect(litCount(0, 40)).toBe(0);
    expect(litCount(0.001, 40)).toBe(1);
    expect(litCount(0.5, 40)).toBe(20);
    expect(litCount(0.999, 40)).toBe(39);
    expect(litCount(1.4, 40)).toBe(40);
    expect(litCount(Number.NaN, 40)).toBe(0);
  });
  it('lights from the floor up, or along from the left', () => {
    expect(gridOrder(2, 2)).toEqual([[0, 1], [1, 1], [0, 0], [1, 0]]);
    expect(gridOrder(2, 2, 'right')).toEqual([[0, 1], [0, 0], [1, 1], [1, 0]]);
  });
  it('rounds a bar to whole rows', () => {
    expect(snapRows(0.51, 10)).toBe(0.5);
    expect(snapRows(0.01, 10)).toBe(0.1);
    expect(snapRows(0, 10)).toBe(0);
  });
  it('writes one path for all dots', () => expect(dotPath([[0, 0], [1, 2]])).toBe('M0.5 0.5h.001M1.5 2.5h.001'));
});

describe('spinner', () => {
  it('reads dots from the braille character', () => {
    expect(brailleCells('⠁')).toEqual([[0, 0]]);
    expect(brailleCells('⣿')).toHaveLength(8);
    expect(brailleCells('⠀')).toHaveLength(0);
  });
  it('always has seven of eight dots lit', () => SPINNER_FRAMES.forEach((f) => expect(brailleCells(f)).toHaveLength(7)));
});
