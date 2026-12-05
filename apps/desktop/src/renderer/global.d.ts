/**
 * Global Type Declarations for Renderer
 */

import type { ExposedAPI } from '../preload/index';

export type {
  ExposedAPI,
  FeedbackReason,
  FeedbackDetails,
  AnalysisProcessingPayload,
  AnalysisErrorPayload,
  McpStatus,
  HistorySummary,
  HistoryEntry,
  HistoryState,
} from '../preload/index';

declare global {
  /** App version from package.json, inlined at build time by electron-vite. */
  const __APP_VERSION__: string;

  interface Window {
    api: ExposedAPI;
    overlayApi: {
      onImage: (cb: (dataUrl: string) => void) => void;
      sendSelection: (rect: { x: number; y: number; w: number; h: number }) => void;
      cancel: () => void;
    };
    chooserApi: {
      onList: (cb: (payload: { displays: { id: string; name: string }[]; thumbnails: string[] }) => void) => void;
      choose: (index: number) => void;
      cancel: () => void;
    };
  }
}

