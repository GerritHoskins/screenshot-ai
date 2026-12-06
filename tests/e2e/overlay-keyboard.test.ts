import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { join, resolve } from 'node:path';
import type { Page } from 'playwright-core';
import { cleanup, launchApp, type TestApp } from './setup';

const dist = resolve(import.meta.dirname, '../../dist');
const WIDTH = 800;
const HEIGHT = 600;

interface Selection { x: number; y: number; w: number; h: number }

describe('Built capture overlay: keyboard selection', () => {
  let app: TestApp;
  let overlay: Page;

  /** Results the overlay sent through its real preload bridge, recorded in the main process. */
  const sent = () => app.application.evaluate(() => (globalThis as unknown as { overlayTest: { selections: Selection[]; cancels: number } }).overlayTest);

  beforeAll(async () => {
    app = await launchApp();
    const opened = app.application.waitForEvent('window');
    // Open the built overlay page with its own preload, without starting a screen capture.
    await app.application.evaluate(async ({ BrowserWindow, ipcMain }, options) => {
      const record = { selections: [] as Selection[], cancels: 0 };
      (globalThis as unknown as { overlayTest: typeof record }).overlayTest = record;
      ipcMain.on('capture:selection', (_event, rect: Selection) => { record.selections.push(rect); });
      ipcMain.on('capture:cancel', () => { record.cancels += 1; });
      const window = new BrowserWindow({
        width: options.width, height: options.height, useContentSize: true,
        webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, preload: options.preload },
      });
      await window.loadFile(options.page);
    }, { preload: join(dist, 'preload/overlay.js'), page: join(dist, 'renderer/overlay.html'), width: WIDTH, height: HEIGHT });
    overlay = await opened;
    await overlay.locator('#hint').waitFor();
    await overlay.setViewportSize({ width: WIDTH, height: HEIGHT });
  }, 30_000);
  afterAll(async () => { if (app) await cleanup(app); });

  const box = () => overlay.locator('#selection').evaluate(element => {
    const { left, top, width, height } = (element as HTMLElement).style;
    return [left, top, width, height].map(value => parseInt(value, 10));
  });

  it('shows the mouse hint and no selection at first', async () => {
    expect(await overlay.locator('#selection').isVisible()).toBe(false);
    expect(await overlay.locator('.hint-default').isVisible()).toBe(true);
    expect(await overlay.locator('.hint-keyboard').isVisible()).toBe(false);
  });

  it('places a centred box on the first arrow key and switches the hint', async () => {
    await overlay.keyboard.press('ArrowRight');
    expect(await box()).toEqual([200, 150, 400, 300]);
    expect(await overlay.locator('.hint-keyboard').isVisible()).toBe(true);
    expect(await overlay.locator('.hint-default').isVisible()).toBe(false);
    expect(await overlay.locator('#selection-status').textContent()).toBe('Selection 400 by 300 pixels at 200, 150. Press Enter to capture.');
    expect((await sent()).selections).toEqual([]);
  });

  it('moves with arrows, resizes with Shift, and takes single-pixel steps with Control', async () => {
    await overlay.keyboard.press('ArrowRight');
    await overlay.keyboard.press('ArrowDown');
    expect(await box()).toEqual([216, 166, 400, 300]);
    await overlay.keyboard.press('Shift+ArrowLeft');
    await overlay.keyboard.press('Shift+ArrowUp');
    expect(await box()).toEqual([216, 166, 384, 284]);
    await overlay.keyboard.press('Control+ArrowLeft');
    await overlay.keyboard.press('Control+Shift+ArrowDown');
    expect(await box()).toEqual([215, 166, 384, 285]);
  });

  it('sends the selection on Enter through the real preload', async () => {
    await overlay.keyboard.press('Enter');
    await expect.poll(async () => (await sent()).selections).toEqual([{ x: 215, y: 166, w: 384, h: 285 }]);
  });

  it('still cancels on Escape', async () => {
    await overlay.keyboard.press('Escape');
    await expect.poll(async () => (await sent()).cancels).toBe(1);
  });
});
