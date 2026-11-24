import { describe, expect, it } from 'vitest';
import { luminance, over, parseColor, withAlpha } from './color';

describe('parseColor', () => {
  it('parses 6-digit hex in either case and with surrounding whitespace', () => {
    expect(parseColor('#1D1D1F')).toEqual({ r: 29, g: 29, b: 31, a: 1 });
    expect(parseColor('  #ff8079 ')).toEqual({ r: 255, g: 128, b: 121, a: 1 });
  });

  it('parses rgb() as opaque and rgba() with its alpha', () => {
    expect(parseColor('rgb(10, 20, 30)')).toEqual({ r: 10, g: 20, b: 30, a: 1 });
    expect(parseColor('rgba(0, 0, 0, 0.08)')).toEqual({ r: 0, g: 0, b: 0, a: 0.08 });
    expect(parseColor('RGBA(255,255,255,0.5)')).toEqual({ r: 255, g: 255, b: 255, a: 0.5 });
  });

  it('accepts fractional channels (as produced by over())', () => {
    expect(parseColor('rgb(127.5, 0, 0.25)')).toEqual({ r: 127.5, g: 0, b: 0.25, a: 1 });
  });

  it.each(['#fff', '#12345', '#1234567', 'red', 'hsl(0, 0%, 0%)', 'rgb(0 0 0)', '', 'rgb(1, 2)'])(
    'rejects unsupported input %j',
    (value) => {
      expect(() => parseColor(value)).toThrow(/Unsupported color/);
    },
  );
});

describe('over', () => {
  it('returns the foreground unchanged when it is opaque', () => {
    expect(over('#102030', '#FFFFFF')).toEqual({ r: 16, g: 32, b: 48, a: 1 });
  });

  it('returns the background when the foreground is fully transparent', () => {
    expect(over('rgba(255, 0, 0, 0)', '#102030')).toEqual({ r: 16, g: 32, b: 48, a: 1 });
  });

  it('blends a translucent foreground linearly by alpha', () => {
    const c = over('rgba(0, 0, 0, 0.5)', '#FFFFFF');
    expect(c.r).toBeCloseTo(127.5);
    expect(c.g).toBeCloseTo(127.5);
    expect(c.b).toBeCloseTo(127.5);
    expect(c.a).toBe(1);
  });
});

describe('luminance', () => {
  it('is 0 for black and 1 for white', () => {
    expect(luminance(parseColor('#000000'))).toBe(0);
    expect(luminance(parseColor('#FFFFFF'))).toBeCloseTo(1, 10);
  });
});

describe('withAlpha', () => {
  it('formats a hex color as rgba() with the given alpha', () => {
    expect(withAlpha('#0065CA', 0.12)).toBe('rgba(0, 101, 202, 0.12)');
    expect(withAlpha('#FFFFFF', 1)).toBe('rgba(255, 255, 255, 1)');
  });

  it('round-trips through parseColor', () => {
    expect(parseColor(withAlpha('#C4271F', 0.2))).toEqual({ r: 196, g: 39, b: 31, a: 0.2 });
  });

  it('rejects unsupported input', () => {
    expect(() => withAlpha('blue', 0.5)).toThrow(/Unsupported color/);
  });
});
