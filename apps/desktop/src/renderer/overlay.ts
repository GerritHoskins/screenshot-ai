import { adjustSelection, initialSelection, isArrowKey, toImageRect, type Rect } from "./overlay-selection";

const bg = document.getElementById("bg") as HTMLDivElement;
const selection = document.getElementById("selection") as HTMLDivElement;
const status = document.getElementById("selection-status");

// Use secure API from preload bridge
if (!window.overlay) {
  throw new Error('Overlay API not available - preload script may not have loaded');
}
const { overlay } = window;

let startX = 0;
let startY = 0;
let dragging = false;
let imageWidth = 0;
let imageHeight = 0;
/** The box being placed with the keyboard; null until an arrow key or Enter starts one. */
let keyboardRect: Rect | null = null;

const windowSize = () => ({ width: window.innerWidth, height: window.innerHeight });

function showSelection(rect: Rect) {
  selection.style.display = "block";
  selection.style.left = `${rect.x}px`;
  selection.style.top = `${rect.y}px`;
  selection.style.width = `${rect.w}px`;
  selection.style.height = `${rect.h}px`;
}

function submit(rect: Rect) {
  overlay.submitSelection(toImageRect(rect, windowSize(), { width: imageWidth, height: imageHeight }));
}

overlay.onImage((dataUrl: string) => {
  bg.style.backgroundImage = `url(${dataUrl})`;
  const img = new Image();
  img.onload = () => {
    imageWidth = img.naturalWidth;
    imageHeight = img.naturalHeight;
  };
  img.src = dataUrl;
});

const dragRect = (event: MouseEvent): Rect => ({
  x: Math.min(event.clientX, startX),
  y: Math.min(event.clientY, startY),
  w: Math.abs(event.clientX - startX),
  h: Math.abs(event.clientY - startY),
});

window.addEventListener("mousedown", (e) => {
  dragging = true;
  // A drag replaces whatever the keyboard had placed.
  keyboardRect = null;
  document.body.classList.remove("keyboard-selecting");
  startX = e.clientX;
  startY = e.clientY;
  showSelection({ x: startX, y: startY, w: 0, h: 0 });
});

window.addEventListener("mousemove", (e) => {
  if (!dragging) return;
  showSelection(dragRect(e));
});

window.addEventListener("mouseup", (e) => {
  if (!dragging) return;
  dragging = false;
  submit(dragRect(e));
});

window.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    overlay.cancel();
    return;
  }
  if (dragging || e.altKey) return;

  if (e.key === "Enter") {
    e.preventDefault();
    if (keyboardRect) {
      submit(keyboardRect);
      return;
    }
  } else if (!isArrowKey(e.key)) {
    return;
  }

  e.preventDefault();
  // The first arrow key (or Enter) places the starting box; later ones move or resize it.
  keyboardRect = keyboardRect
    ? adjustSelection(keyboardRect, e.key, { resize: e.shiftKey, fine: e.ctrlKey || e.metaKey }, windowSize())
    : initialSelection(windowSize());
  document.body.classList.add("keyboard-selecting");
  showSelection(keyboardRect);
  if (status) status.textContent = `Selection ${keyboardRect.w} by ${keyboardRect.h} pixels at ${keyboardRect.x}, ${keyboardRect.y}. Press Enter to capture.`;
});
