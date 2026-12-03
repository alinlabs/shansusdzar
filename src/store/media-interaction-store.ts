import { create } from 'zustand';
import {
  clampViewerIndex,
  supportsMediaConsultation,
  type MediaConsultationMeta,
  type MediaContextPayload,
  type MediaViewerItem,
} from '../lib/media-viewer';

interface ViewerState {
  isOpen: boolean;
  items: MediaViewerItem[];
  activeIndex: number;
  consultation: MediaConsultationMeta | null;
  allowConsultation?: boolean;
  onActiveIndexSync?: (index: number) => void;
}

interface ContextMenuState {
  isOpen: boolean;
  x: number;
  y: number;
  payload: MediaContextPayload | null;
}

interface MediaInteractionStoreState {
  viewer: ViewerState;
  contextMenu: ContextMenuState;
  openViewer: (payload: MediaContextPayload) => void;
  closeViewer: () => void;
  setViewerIndex: (nextIndex: number) => void;
  stepViewer: (delta: number) => void;
  openContextMenu: (x: number, y: number, payload: MediaContextPayload) => void;
  closeContextMenu: () => void;
}

const INITIAL_VIEWER_STATE: ViewerState = {
  isOpen: false,
  items: [],
  activeIndex: 0,
  consultation: null,
  allowConsultation: undefined,
  onActiveIndexSync: undefined,
};

const INITIAL_CONTEXT_MENU_STATE: ContextMenuState = {
  isOpen: false,
  x: 0,
  y: 0,
  payload: null,
};

export const useMediaInteractionStore = create<MediaInteractionStoreState>((set, get) => ({
  viewer: INITIAL_VIEWER_STATE,
  contextMenu: INITIAL_CONTEXT_MENU_STATE,

  openViewer: (payload) => {
    const items = payload.items.length > 0 ? payload.items : [];
    if (items.length === 0) return;

    const activeIndex = clampViewerIndex(payload.initialIndex, items.length, false);
    set({
      contextMenu: INITIAL_CONTEXT_MENU_STATE,
      viewer: {
        isOpen: true,
        items,
        activeIndex,
        consultation: payload.consultation,
        allowConsultation: payload.allowConsultation,
        onActiveIndexSync: payload.onActiveIndexSync,
      },
    });
  },

  closeViewer: () => {
    set({
      viewer: INITIAL_VIEWER_STATE,
    });
  },

  setViewerIndex: (nextIndex) => {
    const current = get().viewer;
    if (!current.isOpen || current.items.length === 0) return;
    const clamped = clampViewerIndex(nextIndex, current.items.length, true);
    set({
      viewer: {
        ...current,
        activeIndex: clamped,
      },
    });
    if (current.onActiveIndexSync) {
      try {
        current.onActiveIndexSync(clamped);
      } catch {
        // Ignore stale callback errors if origin unmounted
      }
    }
  },

  stepViewer: (delta) => {
    const current = get().viewer;
    if (!current.isOpen || current.items.length <= 1) return;
    const clamped = clampViewerIndex(current.activeIndex + delta, current.items.length, true);
    set({
      viewer: {
        ...current,
        activeIndex: clamped,
      },
    });
    if (current.onActiveIndexSync) {
      try {
        current.onActiveIndexSync(clamped);
      } catch {
        // Ignore stale callback errors if origin unmounted
      }
    }
  },

  openContextMenu: (x, y, payload) => {
    if (payload.items.length === 0) return;
    const clampedIndex = clampViewerIndex(payload.initialIndex, payload.items.length, false);
    const allowConsultation =
      payload.allowConsultation ?? supportsMediaConsultation(payload.consultation.sourceKind);

    set({
      contextMenu: {
        isOpen: true,
        x,
        y,
        payload: {
          ...payload,
          initialIndex: clampedIndex,
          allowConsultation,
        },
      },
    });
  },

  closeContextMenu: () => {
    if (!get().contextMenu.isOpen) return;
    set({ contextMenu: INITIAL_CONTEXT_MENU_STATE });
  },
}));
