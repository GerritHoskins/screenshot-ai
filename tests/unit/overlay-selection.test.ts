import { describe, expect, it } from 'vitest';
import {
  KEYBOARD_STEP,
  MIN_KEYBOARD_SIZE,
  adjustSelection,
  initialSelection,
  isArrowKey,
  toImageRect,
} from '../../apps/desktop/src/renderer/overlay-selection';

const bounds = { width: 1000, height: 600 };
const move = { resize: false, fine: false };
const resize = { resize: true, fine: false };

describe('overlay keyboard selection', () => {
  it('starts with a centred box half the size of the screen', () => {
    expect(initialSelection(bounds)).toEqual({ x: 250, y: 150, w: 500, h: 300 });
    expect(initialSelection({ width: 10, height: 10 })).toEqual({ x: 0, y: 0, w: MIN_KEYBOARD_SIZE, h: MIN_KEYBOARD_SIZE });
  });

  it('recognises only arrow keys', () => {
    expect(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].every(isArrowKey)).toBe(true);
    expect(isArrowKey('Enter')).toBe(false);
    expect(isArrowKey('a')).toBe(false);
  });

  it('moves by one step per arrow key and by one pixel with the fine modifier', () => {
    const start = { x: 100, y: 100, w: 200, h: 100 };
    expect(adjustSelection(start, 'ArrowRight', move, bounds)).toEqual({ ...start, x: 100 + KEYBOARD_STEP });
    expect(adjustSelection(start, 'ArrowUp', move, bounds)).toEqual({ ...start, y: 100 - KEYBOARD_STEP });
    expect(adjustSelection(start, 'ArrowLeft', { resize: false, fine: true }, bounds)).toEqual({ ...start, x: 99 });
    expect(adjustSelection(start, 'Enter', move, bounds)).toBe(start);
  });

  it('keeps a moved box inside the screen', () => {
    expect(adjustSelection({ x: 4, y: 4, w: 200, h: 100 }, 'ArrowLeft', move, bounds).x).toBe(0);
    expect(adjustSelection({ x: 4, y: 4, w: 200, h: 100 }, 'ArrowUp', move, bounds).y).toBe(0);
    expect(adjustSelection({ x: 795, y: 495, w: 200, h: 100 }, 'ArrowRight', move, bounds).x).toBe(800);
    expect(adjustSelection({ x: 795, y: 495, w: 200, h: 100 }, 'ArrowDown', move, bounds).y).toBe(500);
  });

  it('resizes from the bottom-right corner without moving the origin', () => {
    const start = { x: 100, y: 100, w: 200, h: 100 };
    expect(adjustSelection(start, 'ArrowRight', resize, bounds)).toEqual({ ...start, w: 200 + KEYBOARD_STEP });
    expect(adjustSelection(start, 'ArrowUp', resize, bounds)).toEqual({ ...start, h: 100 - KEYBOARD_STEP });
  });

  it('limits resizing to the minimum size and the screen edge', () => {
    const small = { x: 100, y: 100, w: MIN_KEYBOARD_SIZE + 2, h: MIN_KEYBOARD_SIZE + 2 };
    expect(adjustSelection(small, 'ArrowLeft', resize, bounds).w).toBe(MIN_KEYBOARD_SIZE);
    expect(adjustSelection(small, 'ArrowUp', resize, bounds).h).toBe(MIN_KEYBOARD_SIZE);
    const large = { x: 100, y: 100, w: 895, h: 495 };
    expect(adjustSelection(large, 'ArrowRight', resize, bounds).w).toBe(900);
    expect(adjustSelection(large, 'ArrowDown', resize, bounds).h).toBe(500);
  });

  it('scales window pixels to image pixels, and falls back to 1:1 before the image loads', () => {
    const rect = { x: 10, y: 20, w: 100, h: 50 };
    expect(toImageRect(rect, bounds, { width: 2000, height: 1200 })).toEqual({ x: 20, y: 40, w: 200, h: 100 });
    expect(toImageRect(rect, bounds, { width: 0, height: 0 })).toEqual(rect);
  });
});
