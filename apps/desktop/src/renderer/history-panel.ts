/**
 * History panel: a popover in the main window header listing stored runs.
 *
 * The panel only lists, opens, deletes and clears; showing an opened run is the
 * main window's job (see onOpen). Rows are built with DOM APIs, never markup
 * strings, because titles come from model output.
 */

import type { HistoryEntry, HistoryState, HistorySummary } from '../preload/index';
import { providerLabel } from './utils/formatting';

export interface HistoryApi {
  list(): Promise<HistoryState>;
  get(id: string): Promise<HistoryEntry | null>;
  remove(id: string): Promise<HistoryState>;
  clear(): Promise<HistoryState>;
  setEnabled(enabled: boolean): Promise<HistoryState>;
}

export interface HistoryPanelOptions {
  api: HistoryApi;
  /** Show a stored run in the results view. */
  onOpen(entry: HistoryEntry): void;
  showToast(message: string): void;
}

export interface HistoryPanel {
  isOpen(): boolean;
  close(restoreFocus: boolean): void;
  /** Disable the trigger (and close the panel) while a capture or analysis is running. */
  setBusy(busy: boolean): void;
}

const byId = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T | null;

/** "Today 14:32", "Yesterday 09:05", or a short date for anything older. */
export function formatHistoryTime(timestamp: number, now: number = Date.now(), locale?: string): string {
  const date = new Date(timestamp);
  const time = date.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  const startOfDay = (value: number) => new Date(value).setHours(0, 0, 0, 0);
  const days = Math.round((startOfDay(now) - startOfDay(timestamp)) / 86_400_000);
  if (days === 0) return `Today ${time}`;
  if (days === 1) return `Yesterday ${time}`;
  return `${date.toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' })} ${time}`;
}

/** "Anthropic · 2 issues": the second line of a history row. */
export function describeHistoryRow(entry: Pick<HistorySummary, 'provider' | 'issueCount'>): string {
  const parts = [providerLabel(entry.provider)];
  if (entry.issueCount > 0) parts.push(`${entry.issueCount} ${entry.issueCount === 1 ? 'issue' : 'issues'}`);
  return parts.filter(Boolean).join(' · ');
}

const DELETE_ICON = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';

export function setupHistoryPanel(options: HistoryPanelOptions): HistoryPanel | null {
  const trigger = byId<HTMLButtonElement>('history-btn');
  const panel = byId('history-panel');
  const list = byId<HTMLUListElement>('history-list');
  const empty = byId('history-empty');
  const enabledToggle = byId<HTMLInputElement>('history-enabled');
  const clearBtn = byId<HTMLButtonElement>('history-clear');
  if (!trigger || !panel || !list || !empty || !enabledToggle || !clearBtn) return null;

  let state: HistoryState = { enabled: true, entries: [] };
  let confirmingClear = false;

  const isOpen = () => !panel.hidden;

  function resetClearConfirm() {
    confirmingClear = false;
    clearBtn!.textContent = 'Clear all';
  }

  function render() {
    enabledToggle!.checked = state.enabled;
    clearBtn!.disabled = state.entries.length === 0;
    resetClearConfirm();
    empty!.hidden = state.entries.length > 0;
    empty!.textContent = state.enabled
      ? 'No runs yet. Finished analyses are listed here.'
      : 'History is off. New runs are not saved.';
    list!.replaceChildren(...state.entries.map(entry => {
      const row = document.createElement('li');
      row.className = 'history-row';

      const open = document.createElement('button');
      open.type = 'button';
      open.className = 'history-open';
      const title = document.createElement('span');
      title.className = 'history-row-title';
      title.textContent = entry.title;
      const meta = document.createElement('span');
      meta.className = 'history-row-meta';
      meta.textContent = [formatHistoryTime(entry.createdAt), describeHistoryRow(entry)].filter(Boolean).join(' · ');
      open.append(title, meta);
      open.addEventListener('click', () => { void openEntry(entry.id); });

      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'btn btn-ghost btn-icon btn-sm history-delete';
      remove.setAttribute('aria-label', `Delete from history: ${entry.title}`);
      remove.title = 'Delete from history';
      remove.innerHTML = DELETE_ICON;
      remove.addEventListener('click', () => { void removeEntry(entry.id); });

      row.append(open, remove);
      return row;
    }));
  }

  /** Apply a fresh state from the main process; a failed request keeps what is shown. */
  async function update(request: () => Promise<HistoryState>, failure: string): Promise<boolean> {
    try {
      state = await request();
      render();
      return true;
    } catch (error) {
      console.error(failure, error);
      options.showToast(failure);
      return false;
    }
  }

  async function openEntry(id: string) {
    try {
      const entry = await options.api.get(id);
      if (!entry) {
        options.showToast('That run is no longer in history');
        await update(() => options.api.list(), "Couldn't load history");
        return;
      }
      close(false);
      options.onOpen(entry);
    } catch (error) {
      console.error('Failed to open history entry:', error);
      options.showToast("Couldn't open that run");
    }
  }

  async function removeEntry(id: string) {
    const index = state.entries.findIndex(entry => entry.id === id);
    if (!(await update(() => options.api.remove(id), "Couldn't delete that run"))) return;
    // Keep keyboard focus in the list: the row that took the deleted one's place, else the previous one.
    const rows = list!.querySelectorAll<HTMLButtonElement>('.history-open');
    (rows[Math.min(index, rows.length - 1)] ?? enabledToggle!).focus();
  }

  function open() {
    panel!.hidden = false;
    trigger!.setAttribute('aria-expanded', 'true');
    void update(() => options.api.list(), "Couldn't load history").then(() => {
      if (!isOpen()) return;
      (list!.querySelector<HTMLButtonElement>('.history-open') ?? enabledToggle!).focus();
    });
  }

  function close(restoreFocus: boolean) {
    if (!isOpen()) return;
    panel!.hidden = true;
    trigger!.setAttribute('aria-expanded', 'false');
    resetClearConfirm();
    if (restoreFocus) trigger!.focus();
  }

  trigger.addEventListener('click', () => { if (isOpen()) close(true); else open(); });

  enabledToggle.addEventListener('change', () => {
    const enabled = enabledToggle.checked;
    void update(() => options.api.setEnabled(enabled), "Couldn't change the history setting").then(ok => {
      if (!ok) enabledToggle.checked = state.enabled;
    });
  });

  // Clearing cannot be undone, so it takes a second, explicit click.
  clearBtn.addEventListener('click', () => {
    if (!confirmingClear) {
      confirmingClear = true;
      clearBtn.textContent = `Delete all ${state.entries.length}?`;
      return;
    }
    void update(() => options.api.clear(), "Couldn't clear history").then(ok => {
      if (ok) {
        options.showToast('History cleared');
        enabledToggle.focus();
      }
    });
  });
  clearBtn.addEventListener('blur', resetClearConfirm);

  panel.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    close(true);
  });
  // Not modal: tabbing out or clicking elsewhere closes it.
  panel.addEventListener('focusout', event => {
    const next = event.relatedTarget as Node | null;
    if (!next || panel.contains(next) || trigger.contains(next)) return;
    close(false);
  });
  document.addEventListener('click', event => {
    const target = event.target as Node;
    // A deleted row's button is already detached when the click bubbles here.
    if (!isOpen() || !target.isConnected || panel.contains(target) || trigger.contains(target)) return;
    close(false);
  });

  return {
    isOpen,
    close,
    setBusy(busy) {
      trigger.disabled = busy;
      if (busy) close(false);
    },
  };
}
