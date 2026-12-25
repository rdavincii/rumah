import { describe, expect, it } from 'vitest';
import { boxRatio, brightness, cutOut, fitInside, inSpot, readableUrl } from '@/lib/dotPhoto';
import { SHAPES, SHAPE_COLS, SHAPE_ROWS, guessShape, isShape, shapeArt, shapeCells, shapeLabel, shapeOf } from '@/lib/shapes';
import { dotsFromPixels } from '@/components/ItemGauge';
import { lightStep } from '@/components/DotPhoto';
import type { Item } from '@/lib/types';

const it_ = (name: string, over: Partial<Item> = {}) => ({ name, unit: 'pcs', category: 'other', ...over }) as Item;

describe('dot shapes', () => {
  it('are all drawn on the same grid, in one piece from top to bottom', () => {
    expect(SHAPES.length).toBeGreaterThan(30);
    for (const s of SHAPES) {
      const art = shapeArt(s);
      expect([s, art.length, ...new Set(art.map((r) => r.length))]).toEqual([s, SHAPE_ROWS, SHAPE_COLS]);
      expect(art.join('').replace(/[#. ]/g, '')).toBe('');
      expect(shapeCells(s).length).toBeGreaterThan(20);
      expect(shapeLabel(s)).toMatch(/^[A-Z]/);
    }
  });
  it('fill from the floor up', () => {
    const rows = shapeCells('bottle').map(([, y]) => y);
    expect(rows).toEqual([...rows].sort((a, b) => b - a));
  });
  it.each([
    ['Milo 1kg', 'cup'], ['Eggs', 'egg'], ['Telur Gred A', 'egg'], ['Maggi kari', 'bowl'], ['Gardenia bread', 'bread'], ['Dynamo detergent', 'detergent'],
    ['Susu segar', 'milk'], ['Beras 5kg', 'sack'], ['Bawang merah', 'onion'], ['Shampoo', 'pump'], ['Ubat gigi', 'tube'], ['Cat food', 'paw'], ['Pisang', 'banana'],
  ])('%s looks like a %s', (name, shape) => expect(guessShape(it_(name))).toBe(shape));
  it('falls back to the unit, then the kind of thing', () => {
    expect(guessShape(it_('Contoh', { unit: 'bottle' }))).toBe('bottle');
    expect(guessShape(it_('Contoh', { category: 'cleaning' }))).toBe('spray');
    expect(guessShape(it_('Contoh'))).toBe('box');
  });
  it('the one the person picked wins, unless it is not a shape', () => {
    expect(shapeOf(it_('Eggs', { shape: 'jar' }))).toBe('jar');
    expect(shapeOf(it_('Eggs', { shape: 'toString' }))).toBe('egg');
    expect(isShape('constructor')).toBe(false);
  });
});

/** A picture `cols` x `rows` with a colour per place. */
const picture = (cols: number, rows: number, at: (x: number, y: number) => [number, number, number]) =>
  Array.from({ length: rows }, (_, y) => Array.from({ length: cols }, (_, x) => [...at(x, y), 255])).flat(2);

describe('photos in dots', () => {
  it('uses the whole range of light, but leaves a flat photo alone', () => {
    const lum = brightness(picture(10, 10, (x) => (x < 5 ? [90, 90, 90] : [140, 140, 140])));
    expect([lum[0], lum[9]]).toEqual([0, 1]);
    expect(brightness(picture(4, 4, () => [128, 128, 128]))[0]).toBeCloseTo(0.5, 1);
  });
  it('takes a pack off its plain background and keeps the white label inside it', () => {
    const px = picture(20, 20, (x, y) => (x > 5 && x < 14 && y > 3 && y < 17 ? (x > 8 && x < 11 && y > 8 && y < 12 ? [255, 255, 255] : [20, 120, 40]) : [255, 255, 255]));
    const inside = cutOut(px, 20, 20)!;
    expect(inside[0]).toBe(false);
    expect(inside[10 * 20 + 9]).toBe(true);
    expect(dotsFromPixels(px, 20, 20)).toMatchObject({ top: 4, bottom: 16 });
  });
  it('uses the whole picture when there is no plain background', () => {
    expect(cutOut(picture(20, 20, (x, y) => ((x + y) % 2 ? [0, 0, 0] : [250, 40, 90])), 20, 20)).toBeNull();
  });
  it('knows which dots are inside a food or a line', () => {
    const s = { x: 0.2, y: 0.2, w: 0.4, h: 0.4 };
    expect([inSpot(s, 0.4, 0.4, true), inSpot(s, 0.21, 0.21, true), inSpot(s, 0.21, 0.21, false), inSpot(s, 0.7, 0.4, false)]).toEqual([true, false, true, false]);
  });
  it('never cuts or stretches the photo', () => {
    expect(fitInside(300, 400, 300, 400)).toEqual({ x: 0, y: 0, w: 1, h: 1 });
    const tall = fitInside(200, 800, 310, 500);
    expect(tall.h).toBeCloseTo(1);
    expect((tall.w * 310) / (tall.h * 500)).toBeCloseTo(0.25);
    expect([boxRatio(100, 1000), boxRatio(1000, 100)]).toEqual([0.62, 1.5]);
  });
  it('asks Google Drive for the address whose pixels can be read', () => {
    expect(readableUrl('https://drive.google.com/thumbnail?id=abc_1-2&sz=w800')).toContain('/d/abc_1-2');
    expect(readableUrl('https://drive.google.com/file/d/xyz/view')).toContain('/d/xyz');
    expect(readableUrl('https://example.com/a.jpg')).toBe('https://example.com/a.jpg');
  });
  it('lights a long receipt in the same time as a plate, never longer than two seconds', () => {
    expect(lightStep(0)).toBe(0);
    expect(lightStep(3)).toBe(190);
    expect(lightStep(60) * 60).toBeLessThanOrEqual(1700.01);
  });
});
