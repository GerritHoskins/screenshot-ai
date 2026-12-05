/**
 * Run history: the main-process side.
 *
 * Owns the store in the user data directory and the history:* IPC channels.
 * Every failure here is contained: history is a convenience and must never
 * break a capture or an analysis.
 */

import { app, ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from 'electron';
import path from 'path';
import { getLogger } from '@logging';
import { isTrustedIpcSender, validateDesktopIpcArgs } from '@security/ipc-hardening';
import type { AIResponse, ScreenshotAnalysis } from '@shared-types/ai-response';
import { HistoryStore, type HistoryEntry, type HistorySent, type HistoryState } from '@/history/store';

let store: HistoryStore | null = null;

function getStore(): HistoryStore {
  store ??= new HistoryStore(path.join(app.getPath('userData'), 'history.json'));
  return store;
}

/** Store a finished run. Never throws; a failed write is logged and the run carries on. */
export function recordRun(response: AIResponse<ScreenshotAnalysis>, sent: HistorySent | null | undefined): void {
  try {
    getStore().add(response, sent ?? null);
  } catch (error) {
    getLogger().warn('history', 'Failed to store run in history', error instanceof Error ? error : undefined);
  }
}

const EMPTY_STATE: HistoryState = { enabled: true, entries: [] };

/** Register the history:* channels for the main window. */
export function registerHistoryHandlers(rendererDirectory: string, getMainWindow: () => BrowserWindow | null): void {
  const handle = <T>(channel: string, fallback: T, run: (...args: unknown[]) => T) => {
    ipcMain.handle(channel, (event: IpcMainInvokeEvent, ...args: unknown[]) => {
      const mainWindow = getMainWindow();
      if (!mainWindow || !isTrustedIpcSender(event, rendererDirectory, undefined, mainWindow) || !validateDesktopIpcArgs(channel, args)) {
        throw new Error('Invalid or untrusted IPC request');
      }
      try {
        return run(...args);
      } catch (error) {
        getLogger().warn('history', `History request failed: ${channel}`, error instanceof Error ? error : undefined);
        return fallback;
      }
    });
  };

  handle<HistoryState>('history:list', EMPTY_STATE, () => getStore().state());
  handle<HistoryEntry | null>('history:get', null, (id) => getStore().get(id as string));
  handle<HistoryState>('history:delete', EMPTY_STATE, (id) => {
    getStore().remove(id as string);
    return getStore().state();
  });
  handle<HistoryState>('history:clear', EMPTY_STATE, () => {
    getStore().clear();
    return getStore().state();
  });
  handle<HistoryState>('history:setEnabled', EMPTY_STATE, (enabled) => {
    getStore().setEnabled(enabled as boolean);
    return getStore().state();
  });
}
