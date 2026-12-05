/**
 * Run history store.
 *
 * Keeps the most recent successful analyses in one JSON file so a result can be
 * reopened later. Only the analysis text and its run details are stored: the
 * captured image never is, so the file cannot leak more than the answer already
 * shown on screen.
 */

import * as fs from 'fs';
import * as path from 'path';
import { randomUUID } from 'crypto';
import type { AIResponse, ScreenshotAnalysis } from '@shared-types/ai-response';

export const HISTORY_MAX_ENTRIES = 50;
/** A single stored run larger than this is skipped rather than bloating the file. */
export const HISTORY_MAX_ENTRY_BYTES = 512 * 1024;
export const HISTORY_TITLE_MAX_LENGTH = 120;
/** Ids are generated here; anything else is rejected before it reaches the store. */
export const HISTORY_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** What a request sent besides the image; null when nothing else was sent. */
export interface HistorySent { contextFiles: number; files?: string[]; customPrompt: boolean }

export interface HistoryEntry {
  id: string;
  createdAt: number;
  title: string;
  issueCount: number;
  provider: string;
  model: string;
  response: AIResponse<ScreenshotAnalysis>;
  sent: HistorySent | null;
}

/** List row: everything except the full response. */
export type HistorySummary = Omit<HistoryEntry, 'response' | 'sent'>;

export interface HistoryState { enabled: boolean; entries: HistorySummary[] }

interface HistoryFile { version: 1; enabled: boolean; entries: HistoryEntry[] }

const EMPTY: HistoryFile = { version: 1, enabled: true, entries: [] };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function firstLine(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.split(/\r?\n/).map(line => line.replace(/^[#>*\-\s]+/, '').trim()).find(Boolean) ?? '';
}

/** A one-line label for the list, taken from the first text the analysis offers. */
export function deriveHistoryTitle(data: unknown): string {
  const source = isRecord(data) ? data : {};
  const answer = source.answer;
  const summary = source.summary;
  const candidates: unknown[] = [
    isRecord(answer) ? answer.question : undefined,
    isRecord(answer) ? answer.response : answer,
    Array.isArray(summary) ? summary.map(item => (isRecord(item) ? item.text ?? item.content : item)).find(item => typeof item === 'string') : undefined,
    isRecord(summary) ? summary.text ?? summary.content ?? summary.summary : summary,
    source.text,
    // Custom prompts return their own fields: prefer a caption-like one, else the first text field.
    source.caption, source.description, source.natural_language,
    ...Object.values(source).filter(value => typeof value === 'string'),
  ];
  const title = candidates.map(firstLine).find(Boolean) ?? UNTITLED;
  return title.length > HISTORY_TITLE_MAX_LENGTH ? `${title.slice(0, HISTORY_TITLE_MAX_LENGTH - 1).trimEnd()}…` : title;
}

function isEntry(value: unknown): value is HistoryEntry {
  return isRecord(value)
    && typeof value.id === 'string' && HISTORY_ID_PATTERN.test(value.id)
    && typeof value.createdAt === 'number' && Number.isFinite(value.createdAt)
    && typeof value.title === 'string'
    && typeof value.issueCount === 'number'
    && typeof value.provider === 'string'
    && typeof value.model === 'string'
    && isRecord(value.response) && value.response.success === true && isRecord(value.response.data);
}

const UNTITLED = 'Untitled analysis';

function toSummary(entry: HistoryEntry): HistorySummary {
  const { id, createdAt, issueCount, provider, model } = entry;
  // Entries stored before a field was recognised get a second chance at a real title.
  const title = entry.title === UNTITLED ? deriveHistoryTitle(entry.response.data) : entry.title;
  return { id, createdAt, title, issueCount, provider, model };
}

export class HistoryStore {
  private cache: HistoryFile | null = null;

  constructor(private readonly filePath: string) {}

  /** A missing or unreadable file reads as an empty history; it is never thrown at the caller. */
  private load(): HistoryFile {
    if (this.cache) return this.cache;
    let loaded: HistoryFile = { ...EMPTY, entries: [] };
    try {
      const raw: unknown = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
      if (isRecord(raw)) {
        loaded = {
          version: 1,
          enabled: raw.enabled !== false,
          entries: Array.isArray(raw.entries) ? raw.entries.filter(isEntry).slice(0, HISTORY_MAX_ENTRIES) : [],
        };
      }
    } catch {
      // No history yet, or a corrupt file: start empty and overwrite on the next save.
    }
    this.cache = loaded;
    return loaded;
  }

  /** Write to a sibling temp file, then rename, so a crash cannot leave a half-written history. */
  private save(next: HistoryFile): void {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const tempPath = `${this.filePath}.tmp`;
    fs.writeFileSync(tempPath, JSON.stringify(next), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tempPath, this.filePath);
    this.cache = next;
  }

  state(): HistoryState {
    const file = this.load();
    return { enabled: file.enabled, entries: file.entries.map(toSummary) };
  }

  get(id: string): HistoryEntry | null {
    if (!HISTORY_ID_PATTERN.test(id)) return null;
    return this.load().entries.find(entry => entry.id === id) ?? null;
  }

  /**
   * Store a successful run, newest first. Returns the stored summary, or null when
   * history is off, the run failed, or the run is too large to keep.
   */
  add(response: AIResponse<ScreenshotAnalysis>, sent: HistorySent | null = null, now: number = Date.now()): HistorySummary | null {
    const file = this.load();
    if (!file.enabled || !response?.success || !response.data) return null;
    const entry: HistoryEntry = {
      id: randomUUID(),
      createdAt: now,
      title: deriveHistoryTitle(response.data),
      issueCount: Array.isArray(response.data.issues) ? response.data.issues.length : 0,
      provider: response.metadata?.provider ?? 'unknown',
      model: response.metadata?.model ?? 'unknown',
      response,
      sent,
    };
    if (Buffer.byteLength(JSON.stringify(entry), 'utf8') > HISTORY_MAX_ENTRY_BYTES) return null;
    this.save({ ...file, entries: [entry, ...file.entries].slice(0, HISTORY_MAX_ENTRIES) });
    return toSummary(entry);
  }

  remove(id: string): boolean {
    const file = this.load();
    const entries = file.entries.filter(entry => entry.id !== id);
    if (entries.length === file.entries.length) return false;
    this.save({ ...file, entries });
    return true;
  }

  clear(): void {
    this.save({ ...this.load(), entries: [] });
  }

  /** Turning history off stops new runs being stored; it does not delete what is already there. */
  setEnabled(enabled: boolean): void {
    const file = this.load();
    if (file.enabled !== enabled) this.save({ ...file, enabled });
  }
}
