import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { analysisResult, cleanup, launchApp, type TestApp } from './setup';
import { HistoryStore } from '../../src/history/store';

describe('Built desktop run history', () => {
  let app: TestApp;
  let historyFile: string;

  beforeAll(async () => {
    app = await launchApp();
    historyFile = join(app.profile, 'history.json');
    // The main process reads the file on first use, so seeding after launch is picked up.
    const seed = new HistoryStore(historyFile);
    seed.add(analysisResult('Older run about a login form'), null, Date.now() - 86_400_000);
    seed.add({ ...analysisResult('Newer run about a stack trace'), data: { answer: 'Newer run about a stack trace', issues: [{ severity: 'high', text: 'Null dereference' }], confidence: 0.8 } }, { contextFiles: 2, files: ['a.ts', 'b.ts'], customPrompt: false });
  }, 30_000);
  afterAll(async () => { if (app) await cleanup(app); });

  it('lists stored runs newest first', async () => {
    await app.page.locator('#history-btn').click();
    const rows = app.page.locator('#history-list .history-row');
    await expect.poll(() => rows.count()).toBe(2);
    expect(await rows.nth(0).locator('.history-row-title').textContent()).toBe('Newer run about a stack trace');
    expect(await rows.nth(0).locator('.history-row-meta').textContent()).toMatch(/^Today .* · OpenAI · 1 issue$/);
    expect(await rows.nth(1).locator('.history-row-meta').textContent()).toMatch(/^Yesterday /);
    expect(await app.page.locator('#history-btn').getAttribute('aria-expanded')).toBe('true');
  });

  it('reopens a run without an image, and blocks Run again and feedback', async () => {
    await app.page.locator('#history-list .history-open').first().click();
    await app.page.locator('#results').waitFor({ state: 'visible' });
    expect(await app.page.locator('#history-panel').isHidden()).toBe(true);
    expect(await app.page.locator('#status-text').textContent()).toBe('From history');
    expect(await app.page.locator('#content-summary').textContent()).toContain('Newer run about a stack trace');
    expect(await app.page.locator('#run-again-btn').isDisabled()).toBe(true);
    expect(await app.page.locator('#feedback-buttons').isHidden()).toBe(true);
    expect(await app.page.locator('#export-btn').isDisabled()).toBe(false);
    expect(await app.page.locator('#screenshot-preview').isDisabled()).toBe(true);
    expect(await app.page.locator('#screenshot-preview').textContent()).toContain('Screenshots are not kept in history');
    expect(await app.page.locator('#screenshot-metadata').textContent()).toContain('Saved');
  });

  it('closes on Escape and returns focus to the History button', async () => {
    await app.page.locator('#history-btn').click();
    await app.page.locator('#history-list .history-open').first().waitFor();
    await app.page.keyboard.press('Escape');
    expect(await app.page.locator('#history-panel').isHidden()).toBe(true);
    expect(await app.page.evaluate(() => document.activeElement?.id)).toBe('history-btn');
  });

  it('deletes one run and persists the change', async () => {
    await app.page.locator('#history-btn').click();
    await app.page.locator('#history-list .history-delete').first().click();
    await expect.poll(() => app.page.locator('#history-list .history-row').count()).toBe(1);
    expect(await app.page.locator('#history-panel').isVisible()).toBe(true);
    const saved = JSON.parse(readFileSync(historyFile, 'utf8'));
    expect(saved.entries.map((entry: { title: string }) => entry.title)).toEqual(['Older run about a login form']);
  });

  it('asks for a second click before clearing everything', async () => {
    const clear = app.page.locator('#history-clear');
    await clear.click();
    expect(await clear.textContent()).toBe('Delete all 1?');
    expect(await app.page.locator('#history-list .history-row').count()).toBe(1);
    await clear.click();
    await expect.poll(() => app.page.locator('#history-list .history-row').count()).toBe(0);
    expect(await app.page.locator('#history-empty').textContent()).toContain('No runs yet');
    expect(JSON.parse(readFileSync(historyFile, 'utf8')).entries).toEqual([]);
  });

  it('turns saving off and on through the real preload', async () => {
    await app.page.locator('#history-enabled').uncheck();
    await expect.poll(() => JSON.parse(readFileSync(historyFile, 'utf8')).enabled).toBe(false);
    expect(await app.page.locator('#history-empty').textContent()).toContain('History is off');
    await app.page.locator('#history-enabled').check();
    await expect.poll(() => JSON.parse(readFileSync(historyFile, 'utf8')).enabled).toBe(true);
  });

  it('rejects malformed ids at the IPC boundary', async () => {
    const rejected = await app.page.evaluate(() => window.api.history.get('../settings.json').then(() => false, () => true));
    expect(rejected).toBe(true);
  });
});
