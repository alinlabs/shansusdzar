import { create } from 'zustand';
import { getActiveSessionUserId } from '../lib/data-repository';
import {
  formatClientCode,
  resolveNextClientCode,
  resolveNextClientSequence,
} from '../lib/document-numbering';
import {
  readLocalCacheItem,
  registerStoreReloadHandler,
  subscribeLocalCacheChange,
  writeLocalCacheItem,
} from '../lib/indexeddb-storage';
import { normalizeClientWilayahAddress } from '../lib/wilayah-indonesia';
import type {
  MarketingCampaign,
  MarketingCampaignLog,
  MarketingContact,
} from '../types/marketing';

export const MARKETING_STORAGE_KEY = 'shansusdzar-marketing-v1';

interface PersistedMarketingPayload {
  schemaVersion: number;
  updatedAt: string;
  contacts: MarketingContact[];
  campaignItems: MarketingCampaign[];
  campaigns: MarketingCampaignLog[];
}

const DEFAULT_CONTACTS: MarketingContact[] = [];
const DEFAULT_CAMPAIGN_ITEMS: MarketingCampaign[] = [];
const DEFAULT_CAMPAIGNS: MarketingCampaignLog[] = [];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const CURRENT_MARKETING_SCHEMA_VERSION = 5;

function loadMarketingState(): PersistedMarketingPayload {
  const fallback: PersistedMarketingPayload = {
    schemaVersion: CURRENT_MARKETING_SCHEMA_VERSION,
    updatedAt: '2026-11-26T09:00:00.000Z',
    contacts: structuredClone(DEFAULT_CONTACTS),
    campaignItems: structuredClone(DEFAULT_CAMPAIGN_ITEMS),
    campaigns: structuredClone(DEFAULT_CAMPAIGNS),
  };

  if (typeof window === 'undefined') return fallback;

  try {
    const raw = readLocalCacheItem(MARKETING_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed: unknown = JSON.parse(raw);
    if (
      !isRecord(parsed) ||
      (parsed.schemaVersion !== 3 &&
        parsed.schemaVersion !== 4 &&
        parsed.schemaVersion !== CURRENT_MARKETING_SCHEMA_VERSION)
    ) {
      return fallback;
    }

    const migratedContacts = Array.isArray(parsed.contacts)
      ? (parsed.contacts as MarketingContact[]).map((c) => {
          const seed = DEFAULT_CONTACTS.find((d) => d.id === c.id);
          const alamat =
            normalizeClientWilayahAddress(c.alamat) ??
            (seed?.alamat ? structuredClone(seed.alamat) : undefined);
          return {
            ...c,
            kota: !c.alamat && seed?.alamat ? seed.kota : c.kota,
            ...(alamat ? { alamat } : {}),
            sumber:
              (c.sumber as string) === 'Invoice / SPKS' ? 'Invoice / SPK' : c.sumber,
          };
        })
      : fallback.contacts;

    const payload: PersistedMarketingPayload = {
      schemaVersion: CURRENT_MARKETING_SCHEMA_VERSION,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : fallback.updatedAt,
      contacts: migratedContacts,
      campaignItems: Array.isArray(parsed.campaignItems)
        ? (parsed.campaignItems as MarketingCampaign[])
        : fallback.campaignItems,
      campaigns: Array.isArray(parsed.campaigns)
        ? (parsed.campaigns as MarketingCampaignLog[])
        : fallback.campaigns,
    };
    if (parsed.schemaVersion !== CURRENT_MARKETING_SCHEMA_VERSION) {
      saveMarketingState(payload);
    }
    return payload;
  } catch {
    return fallback;
  }
}

function saveMarketingState(payload: PersistedMarketingPayload): void {
  if (typeof window === 'undefined') return;
  try {
    writeLocalCacheItem(MARKETING_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage serialization errors
  }
}

export interface PublicProfileAdminSyncInput {
  profileId: string;
  fullName: string;
  phone: string;
  normalizedPhoneDigits: string;
  city: string;
  address: string;
  coordinatesLabel?: string | null;
  tags?: string[];
  activityNote?: string | null;
  nowIso?: string;
}

function buildWebProfileNote(input: PublicProfileAdminSyncInput): string {
  const parts: string[] = [`Alamat: ${input.address.trim()}`];
  if (input.coordinatesLabel?.trim()) {
    parts.push(`Koordinat: ${input.coordinatesLabel.trim()}`);
  }
  if (input.activityNote?.trim()) {
    parts.push(input.activityNote.trim());
  }
  return parts.join(' · ');
}

export function upsertPublicProfileContact(
  contacts: readonly MarketingContact[],
  input: PublicProfileAdminSyncInput
): MarketingContact[] {
  const cleanName = input.fullName.trim();
  const cleanDigits = input.normalizedPhoneDigits.replace(/\D/g, '');
  if (!cleanName || cleanDigits.length < 9) {
    return [...contacts];
  }

  const nowIso = input.nowIso || new Date().toISOString();
  const deterministicId = `mkt-usr-${input.profileId}`;
  const incomingTags = (input.tags ?? ['profil-user']).filter(Boolean);
  const nextWebNote = buildWebProfileNote(input);

  const existingIndex = contacts.findIndex(
    (item) => item.id === deterministicId || (item.teleponTerstandar && item.teleponTerstandar === cleanDigits)
  );

  if (existingIndex >= 0) {
    const existing = contacts[existingIndex];
    const mergedTags = Array.from(new Set([...existing.labelTag, ...incomingTags]));
    const updatedCatatan =
      existing.sumber === 'Form Pesanan Web'
        ? nextWebNote
        : existing.catatan.trim()
          ? `${existing.catatan.trim()} | ${nextWebNote}`
          : nextWebNote;

    const updatedContact: MarketingContact = {
      ...existing,
      nama: cleanName,
      telepon: input.phone.trim() || existing.telepon,
      teleponTerstandar: cleanDigits,
      kota: input.city.trim() || existing.kota || 'Purwakarta',
      labelTag: mergedTags,
      izinWhatsapp: true,
      catatan: updatedCatatan,
    };

    return contacts.map((item, idx) => (idx === existingIndex ? updatedContact : item));
  }

  const createdContact: MarketingContact = {
    id: deterministicId,
    kodeKlien: resolveNextClientCode(contacts),
    nama: cleanName,
    namaPerusahaan: 'Pribadi',
    telepon: input.phone.trim(),
    teleponTerstandar: cleanDigits,
    email: '',
    kota: input.city.trim() || 'Purwakarta',
    segmen: 'Prospek Baru',
    sumber: 'Form Pesanan Web',
    labelTag: Array.from(new Set(incomingTags)),
    izinWhatsapp: true,
    izinEmail: false,
    catatan: nextWebNote,
    terakhirDihubungi: null,
    dibuatPada: nowIso,
  };

  return [createdContact, ...contacts];
}

interface MarketingStoreState extends PersistedMarketingPayload {
  upsertContact: (contact: MarketingContact) => void;
  syncPublicProfileContact: (input: PublicProfileAdminSyncInput) => void;
  importContacts: (contacts: readonly MarketingContact[]) => void;
  deleteContact: (contactId: string) => void;
  markContactsContacted: (contactIds: readonly string[], timestamp?: string) => void;
  upsertCampaignItem: (campaign: MarketingCampaign) => void;
  deleteCampaignItem: (campaignId: string) => void;
  markCampaignSent: (campaignId: string, sentCountDelta: number, timestamp?: string) => void;
  recordCampaignLog: (log: Omit<MarketingCampaignLog, 'id' | 'waktuKirim'>) => void;
  deleteCampaignLog: (logId: string) => void;
  replaceMarketingFromRemote: (payload: {
    contacts?: MarketingContact[];
    campaignItems?: MarketingCampaign[];
    campaigns?: MarketingCampaignLog[];
  }) => void;
  reloadFromStorage: () => void;
  resetMarketingDefaults: () => void;
}

function persistFromState(state: MarketingStoreState): void {
  saveMarketingState({
    schemaVersion: CURRENT_MARKETING_SCHEMA_VERSION,
    updatedAt: state.updatedAt,
    contacts: state.contacts,
    campaignItems: state.campaignItems,
    campaigns: state.campaigns,
  });
}

const initialState = loadMarketingState();

export const useMarketingStore = create<MarketingStoreState>((set, get) => ({
  ...initialState,

  upsertContact: (contact) => {
    const state = get();
    const prev = state.contacts.find((item) => item.id === contact.id);
    const exists = Boolean(prev);
    const ownerId =
      contact.createdByUserId ?? prev?.createdByUserId ?? getActiveSessionUserId() ?? null;
    const baseContact: MarketingContact = contact.kodeKlien?.trim()
      ? contact
      : { ...contact, kodeKlien: resolveNextClientCode(state.contacts) };
    const normalizedContact: MarketingContact = {
      ...baseContact,
      ...(ownerId ? { createdByUserId: ownerId } : {}),
    };
    const nextContacts = exists
      ? state.contacts.map((item) => (item.id === normalizedContact.id ? normalizedContact : item))
      : [normalizedContact, ...state.contacts];

    set({
      updatedAt: new Date().toISOString(),
      contacts: nextContacts,
    });
    persistFromState(get());
  },

  syncPublicProfileContact: (input) => {
    const state = get();
    const nextContacts = upsertPublicProfileContact(state.contacts, input);
    set({
      updatedAt: new Date().toISOString(),
      contacts: nextContacts,
    });
    persistFromState(get());
  },

  importContacts: (contacts) => {
    if (contacts.length === 0) return;
    const state = get();
    let nextSeq = resolveNextClientSequence(state.contacts);
    const ownerId = getActiveSessionUserId();
    const stamped = contacts.map((item) => {
      const kodeKlien = item.kodeKlien?.trim() || formatClientCode(nextSeq++);
      const itemOwner = item.createdByUserId ?? ownerId ?? null;
      return {
        ...item,
        kodeKlien,
        ...(itemOwner ? { createdByUserId: itemOwner } : {}),
      };
    });
    set({
      updatedAt: new Date().toISOString(),
      contacts: [...stamped, ...state.contacts],
    });
    persistFromState(get());
  },

  deleteContact: (contactId) => {
    set({
      updatedAt: new Date().toISOString(),
      contacts: get().contacts.filter((item) => item.id !== contactId),
    });
    persistFromState(get());
  },

  markContactsContacted: (contactIds, timestamp) => {
    if (contactIds.length === 0) return;
    const idSet = new Set(contactIds);
    const ts = timestamp || new Date().toISOString();
    const nextContacts = get().contacts.map((item) =>
      idSet.has(item.id) ? { ...item, terakhirDihubungi: ts } : item
    );
    set({
      updatedAt: ts,
      contacts: nextContacts,
    });
    persistFromState(get());
  },

  upsertCampaignItem: (campaign) => {
    const state = get();
    const prev = state.campaignItems.find((item) => item.id === campaign.id);
    const exists = Boolean(prev);
    const ownerId =
      campaign.createdByUserId ?? prev?.createdByUserId ?? getActiveSessionUserId() ?? null;
    const stampedCampaign: MarketingCampaign = {
      ...campaign,
      ...(ownerId ? { createdByUserId: ownerId } : {}),
    };
    const nextItems = exists
      ? state.campaignItems.map((item) => (item.id === stampedCampaign.id ? stampedCampaign : item))
      : [stampedCampaign, ...state.campaignItems];

    set({
      updatedAt: new Date().toISOString(),
      campaignItems: nextItems,
    });
    persistFromState(get());
  },

  deleteCampaignItem: (campaignId) => {
    set({
      updatedAt: new Date().toISOString(),
      campaignItems: get().campaignItems.filter((item) => item.id !== campaignId),
    });
    persistFromState(get());
  },

  markCampaignSent: (campaignId, sentCountDelta, timestamp) => {
    const ts = timestamp || new Date().toISOString();
    const nextItems = get().campaignItems.map((item) => {
      if (item.id !== campaignId) return item;
      return {
        ...item,
        jumlahTerkirim: item.jumlahTerkirim + Math.max(0, sentCountDelta),
        terakhirDikirim: ts,
        diperbaruiPada: ts,
      };
    });
    set({
      updatedAt: ts,
      campaignItems: nextItems,
    });
    persistFromState(get());
  },

  recordCampaignLog: (input) => {
    const ownerId = input.createdByUserId ?? getActiveSessionUserId() ?? null;
    const newLog: MarketingCampaignLog = {
      ...input,
      id: `mkt-log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      waktuKirim: new Date().toISOString(),
      ...(ownerId ? { createdByUserId: ownerId } : {}),
    };
    set({
      updatedAt: newLog.waktuKirim,
      campaigns: [newLog, ...get().campaigns],
    });
    persistFromState(get());
  },

  deleteCampaignLog: (logId) => {
    set({
      updatedAt: new Date().toISOString(),
      campaigns: get().campaigns.filter((item) => item.id !== logId),
    });
    persistFromState(get());
  },

  replaceMarketingFromRemote: (payload) => {
    const state = get();
    const next: PersistedMarketingPayload = {
      schemaVersion: CURRENT_MARKETING_SCHEMA_VERSION,
      updatedAt: new Date().toISOString(),
      contacts: Array.isArray(payload.contacts) ? payload.contacts : state.contacts,
      campaignItems: Array.isArray(payload.campaignItems)
        ? payload.campaignItems
        : state.campaignItems,
      campaigns: Array.isArray(payload.campaigns) ? payload.campaigns : state.campaigns,
    };
    saveMarketingState(next);
    set(next);
  },

  reloadFromStorage: () => {
    set(loadMarketingState());
  },

  resetMarketingDefaults: () => {
    set({
      updatedAt: new Date().toISOString(),
      contacts: structuredClone(DEFAULT_CONTACTS),
      campaignItems: structuredClone(DEFAULT_CAMPAIGN_ITEMS),
      campaigns: structuredClone(DEFAULT_CAMPAIGNS),
    });
    persistFromState(get());
  },
}));

registerStoreReloadHandler(() => {
  useMarketingStore.getState().reloadFromStorage();
});

if (typeof window !== 'undefined') {
  subscribeLocalCacheChange(MARKETING_STORAGE_KEY, () => {
    useMarketingStore.setState(loadMarketingState());
  });
}
