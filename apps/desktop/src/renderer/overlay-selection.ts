/**
 * Keyboard selection geometry for the capture overlay.
 *
 * Pure functions, so selecting a region without a mouse can be tested without a window:
 * arrows move the box, Shift+arrows resize it from its bottom-right corner, and Ctrl (or
 * Cmd) switches to single-pixel steps.
 */

export interface Rect { x: number; y: number; w: number; h: number }
export interface Size { width: number; height: number }

export const KEYBOARD_STEP = 16;
export const KEYBOARD_FINE_STEP = 1;
/** Smaller boxes are easy to lose on screen and too small to analyse. */
export const MIN_KEYBOARD_SIZE = 16;

const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

export const isArrowKey = (key: string): boolean => key in ARROWS;

const clamp = (value: number, minimum: number, maximum: number) => Math.min(Math.max(value, minimum), Math.max(minimum, maximum));

/** The box a keyboard user starts from: centred, half the screen in each direction. */
export function initialSelection(bounds: Size): Rect {
  const w = Math.max(MIN_KEYBOARD_SIZE, Math.round(bounds.width / 2));
  const h = Math.max(MIN_KEYBOARD_SIZE, Math.round(bounds.height / 2));
  return { x: Math.max(0, Math.round((bounds.width - w) / 2)), y: Math.max(0, Math.round((bounds.height - h) / 2)), w, h };
}

/** Apply one arrow key press. The result always stays inside the bounds. */
export function adjustSelection(rect: Rect, key: string, modifiers: { resize: boolean; fine: boolean }, bounds: Size): Rect {
  const direction = ARROWS[key];
  if (!direction) return rect;
  const step = modifiers.fine ? KEYBOARD_FINE_STEP : KEYBOARD_STEP;
  const [dx, dy] = [direction[0] * step, direction[1] * step];
  if (modifiers.resize) {
    return {
      ...rect,
      w: clamp(rect.w + dx, MIN_KEYBOARD_SIZE, bounds.width - rect.x),
      h: clamp(rect.h + dy, MIN_KEYBOARD_SIZE, bounds.height - rect.y),
    };
  }
  return {
    ...rect,
    x: clamp(rect.x + dx, 0, bounds.width - rect.w),
    y: clamp(rect.y + dy, 0, bounds.height - rect.h),
  };
}

/** Convert a box in window pixels to image pixels (the capture can be larger than the window). */
export function toImageRect(rect: Rect, window: Size, image: Size): Rect {
  const scaleX = image.width > 0 && window.width > 0 ? image.width / window.width : 1;
  const scaleY = image.height > 0 && window.height > 0 ? image.height / window.height : 1;
  return {
    x: Math.round(rect.x * scaleX),
    y: Math.round(rect.y * scaleY),
    w: Math.round(rect.w * scaleX),
    h: Math.round(rect.h * scaleY),
  };
}
