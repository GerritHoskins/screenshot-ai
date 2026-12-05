import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  HISTORY_ID_PATTERN,
  HISTORY_MAX_ENTRIES,
  HISTORY_MAX_ENTRY_BYTES,
  HISTORY_TITLE_MAX_LENGTH,
  HistoryStore,
  deriveHistoryTitle,
} from '../../src/history/store';
import { validateDesktopIpcArgs } from '../../src/security/ipc-hardening';
import { describeHistoryRow, formatHistoryTime } from '../../apps/desktop/src/renderer/history-panel';
import type { AIResponse, ScreenshotAnalysis } from '../../src/types/ai-response';

function response(data: Partial<ScreenshotAnalysis> = { answer: 'It is a login form.' }): AIResponse<ScreenshotAnalysis> {
  return {
    success: true,
    data: data as ScreenshotAnalysis,
    metadata: { model: 'test-model', provider: 'anthropic', promptTokens: 10, completionTokens: 20, latencyMs: 1200, attemptNumber: 1 },
  } as AIResponse<ScreenshotAnalysis>;
}

let directory: string;
let file: string;

beforeEach(() => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'screenshot-ai-history-'));
  file = path.join(directory, 'nested', 'history.json');
});

afterEach(() => {
  fs.rmSync(directory, { recursive: true, force: true });
});

describe('HistoryStore', () => {
  it('starts empty and enabled when no file exists', () => {
    expect(new HistoryStore(file).state()).toEqual({ enabled: true, entries: [] });
    expect(fs.existsSync(file)).toBe(false);
  });

  it('stores runs newest first and returns summaries without the response', () => {
    const store = new HistoryStore(file);
    const first = store.add(response({ answer: 'First' }), null, 1000)!;
    const second = store.add(response({ answer: 'Second', issues: [{ text: 'a' }, { text: 'b' }] }), { contextFiles: 2, customPrompt: false }, 2000)!;

    expect(first.id).toMatch(HISTORY_ID_PATTERN);
    const { entries } = store.state();
    expect(entries.map(entry => entry.title)).toEqual(['Second', 'First']);
    expect(entries[0]).toEqual({ id: second.id, createdAt: 2000, title: 'Second', issueCount: 2, provider: 'anthropic', model: 'test-model' });
    expect(entries[0]).not.toHaveProperty('response');
  });

  it('returns the full entry by id, and null for unknown or malformed ids', () => {
    const store = new HistoryStore(file);
    const summary = store.add(response({ answer: 'Full' }), { contextFiles: 1, files: ['a.ts'], customPrompt: true })!;

    const entry = store.get(summary.id)!;
    expect(entry.response.data?.answer).toBe('Full');
    expect(entry.sent).toEqual({ contextFiles: 1, files: ['a.ts'], customPrompt: true });
    expect(store.get('00000000-0000-0000-0000-000000000000')).toBeNull();
    expect(store.get('../settings')).toBeNull();
  });

  it('persists across instances', () => {
    const summary = new HistoryStore(file).add(response({ answer: 'Persisted' }))!;
    const reopened = new HistoryStore(file);
    expect(reopened.state().entries.map(entry => entry.id)).toEqual([summary.id]);
    expect(reopened.get(summary.id)?.response.data?.answer).toBe('Persisted');
  });

  it('keeps only the most recent entries', () => {
    const store = new HistoryStore(file);
    for (let index = 0; index < HISTORY_MAX_ENTRIES + 5; index += 1) store.add(response({ answer: `Run ${index}` }), null, index);
    const { entries } = store.state();
    expect(entries).toHaveLength(HISTORY_MAX_ENTRIES);
    expect(entries[0].title).toBe(`Run ${HISTORY_MAX_ENTRIES + 4}`);
    expect(entries.at(-1)?.title).toBe('Run 5');
  });

  it('does not store failed runs or runs that are too large', () => {
    const store = new HistoryStore(file);
    expect(store.add({ success: false, error: { code: 'UNKNOWN_ERROR', message: 'no', retryable: false } } as unknown as AIResponse<ScreenshotAnalysis>)).toBeNull();
    expect(store.add(response({ answer: 'x'.repeat(HISTORY_MAX_ENTRY_BYTES) }))).toBeNull();
    expect(store.state().entries).toEqual([]);
  });

  it('removes one entry and reports whether it existed', () => {
    const store = new HistoryStore(file);
    const keep = store.add(response({ answer: 'Keep' }), null, 1)!;
    const drop = store.add(response({ answer: 'Drop' }), null, 2)!;
    expect(store.remove(drop.id)).toBe(true);
    expect(store.remove(drop.id)).toBe(false);
    expect(store.state().entries.map(entry => entry.id)).toEqual([keep.id]);
  });

  it('clears every entry but keeps the enabled setting', () => {
    const store = new HistoryStore(file);
    store.add(response());
    store.setEnabled(false);
    store.clear();
    expect(new HistoryStore(file).state()).toEqual({ enabled: false, entries: [] });
  });

  it('stops storing while disabled without deleting existing entries', () => {
    const store = new HistoryStore(file);
    store.add(response({ answer: 'Before' }));
    store.setEnabled(false);
    expect(store.add(response({ answer: 'While off' }))).toBeNull();
    expect(store.state().entries.map(entry => entry.title)).toEqual(['Before']);
    store.setEnabled(true);
    expect(store.add(response({ answer: 'After' }))).not.toBeNull();
  });

  it('treats a corrupt file as empty and drops malformed entries', () => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, '{not json');
    expect(new HistoryStore(file).state()).toEqual({ enabled: true, entries: [] });

    const valid = new HistoryStore(path.join(directory, 'seed.json'));
    const summary = valid.add(response({ answer: 'Valid' }))!;
    const seeded = JSON.parse(fs.readFileSync(path.join(directory, 'seed.json'), 'utf8'));
    seeded.entries.push({ id: '../escape', createdAt: 1, title: 't', issueCount: 0, provider: 'p', model: 'm', response: { success: true, data: {} } });
    seeded.entries.push({ id: summary.id, title: 'missing fields' });
    seeded.entries.push('nonsense');
    fs.writeFileSync(file, JSON.stringify(seeded));
    expect(new HistoryStore(file).state().entries.map(entry => entry.id)).toEqual([summary.id]);
  });

  it('never writes image data: an entry holds only the response and run details', () => {
    const store = new HistoryStore(file);
    store.add(response({ answer: 'Text only' }), { contextFiles: 0, customPrompt: false });
    const [entry] = JSON.parse(fs.readFileSync(file, 'utf8')).entries;
    expect(Object.keys(entry).sort()).toEqual(['createdAt', 'id', 'issueCount', 'model', 'provider', 'response', 'sent', 'title']);
    expect(fs.readFileSync(file, 'utf8')).not.toContain('data:image');
  });
});

describe('deriveHistoryTitle', () => {
  it('uses the first meaningful line of the answer, without Markdown markers', () => {
    expect(deriveHistoryTitle({ answer: '\n## Login form\nMore detail' })).toBe('Login form');
    expect(deriveHistoryTitle({ answer: { question: 'What is this?', response: 'A form' } })).toBe('What is this?');
    expect(deriveHistoryTitle({ answer: { response: 'A form' } })).toBe('A form');
  });

  it('falls back to the summary, then the extracted text, then a placeholder', () => {
    expect(deriveHistoryTitle({ summary: ['- First point', 'Second'] })).toBe('First point');
    expect(deriveHistoryTitle({ summary: { text: 'Object summary' } })).toBe('Object summary');
    expect(deriveHistoryTitle({ text: 'Extracted text' })).toBe('Extracted text');
    expect(deriveHistoryTitle({ tags: { subject: ['ui'] }, booru_format: 'ui, dark', caption: 'A dark UI screenshot.' })).toBe('A dark UI screenshot.');
    expect(deriveHistoryTitle({ tags: {}, booru_format: 'ui, dark' })).toBe('ui, dark');
    expect(deriveHistoryTitle({})).toBe('Untitled analysis');
    expect(deriveHistoryTitle(null)).toBe('Untitled analysis');
  });

  it('truncates long titles', () => {
    const title = deriveHistoryTitle({ answer: 'word '.repeat(100) });
    expect(title.length).toBeLessThanOrEqual(HISTORY_TITLE_MAX_LENGTH);
    expect(title.endsWith('…')).toBe(true);
  });
});

describe('history IPC validation', () => {
  const id = '123e4567-e89b-42d3-a456-426614174000';

  it('accepts the argument shapes the preload bridge sends', () => {
    expect(validateDesktopIpcArgs('history:list', [])).toBe(true);
    expect(validateDesktopIpcArgs('history:clear', [])).toBe(true);
    expect(validateDesktopIpcArgs('history:get', [id])).toBe(true);
    expect(validateDesktopIpcArgs('history:delete', [id])).toBe(true);
    expect(validateDesktopIpcArgs('history:setEnabled', [false])).toBe(true);
  });

  it('rejects extra arguments, non-UUID ids and non-boolean flags', () => {
    expect(validateDesktopIpcArgs('history:list', ['all'])).toBe(false);
    expect(validateDesktopIpcArgs('history:clear', [{}])).toBe(false);
    expect(validateDesktopIpcArgs('history:get', [])).toBe(false);
    expect(validateDesktopIpcArgs('history:get', ['../settings.json'])).toBe(false);
    expect(validateDesktopIpcArgs('history:get', [id.toUpperCase()])).toBe(false);
    expect(validateDesktopIpcArgs('history:get', [id, id])).toBe(false);
    expect(validateDesktopIpcArgs('history:delete', [42])).toBe(false);
    expect(validateDesktopIpcArgs('history:setEnabled', ['false'])).toBe(false);
    expect(validateDesktopIpcArgs('history:setEnabled', [])).toBe(false);
  });
});

describe('history panel formatting', () => {
  const now = new Date(2026, 11, 5, 15, 0).getTime();

  it('labels today, yesterday and older runs', () => {
    expect(formatHistoryTime(new Date(2026, 11, 5, 9, 5).getTime(), now, 'en-GB')).toBe('Today 09:05');
    expect(formatHistoryTime(new Date(2026, 11, 4, 23, 59).getTime(), now, 'en-GB')).toBe('Yesterday 23:59');
    expect(formatHistoryTime(new Date(2026, 10, 20, 8, 30).getTime(), now, 'en-GB')).toBe('20 Nov 2026 08:30');
  });

  it('describes a row by provider and issue count', () => {
    expect(describeHistoryRow({ provider: 'anthropic', issueCount: 0 })).toBe('Anthropic');
    expect(describeHistoryRow({ provider: 'openai', issueCount: 1 })).toBe('OpenAI · 1 issue');
    expect(describeHistoryRow({ provider: 'openai', issueCount: 3 })).toBe('OpenAI · 3 issues');
  });
});
