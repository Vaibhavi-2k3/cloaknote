import { createStore, type Row, type Store } from 'tinybase';
import { createIndexedDbPersister } from 'tinybase/persisters/persister-indexed-db';
import { useTable } from 'tinybase/ui-react';
import { SEED_NOTES } from '../data/seedNotes';
import type { NoteRecord, VaultScope } from '../types/cloaknote';

export const vaultStore: Store = createStore();

let initialized = false;

function rowToNote(id: string, row: Row): NoteRecord {
  let tags: string[] = [];
  if (typeof row.tagsJson === 'string') {
    try {
      const parsed = JSON.parse(row.tagsJson);
      if (Array.isArray(parsed)) tags = parsed.map(String);
    } catch {
      tags = [];
    }
  }

  return {
    id,
    title: String(row.title ?? 'Untitled Note'),
    content: String(row.content ?? ''),
    vault: row.vault === 'synced' ? 'synced' : 'local',
    tags,
    createdAt: Number(row.createdAt ?? Date.now()),
    updatedAt: Number(row.updatedAt ?? Date.now()),
    lastSummary: row.lastSummary ? String(row.lastSummary) : undefined,
    syncedAt: typeof row.syncedAt === 'number' ? row.syncedAt : undefined,
  };
}

function noteToRow(note: NoteRecord): Row {
  return {
    title: note.title,
    content: note.content,
    vault: note.vault,
    tagsJson: JSON.stringify(note.tags),
    createdAt: note.createdAt,
    updatedAt: note.updatedAt,
    lastSummary: note.lastSummary ?? '',
    syncedAt: note.syncedAt ?? 0,
  };
}

export function seedStoreIfEmpty(targetStore: Store = vaultStore): void {
  const rowIds = targetStore.getRowIds('notes');
  if (rowIds.length > 0) return;

  targetStore.transaction(() => {
    for (const note of SEED_NOTES) {
      targetStore.setRow('notes', note.id, noteToRow(note));
    }
  });
}

/**
 * Initializes TinyBase offline IndexedDB persistence (`cloaknote_vault_v1`).
 * Falls back cleanly in non-IndexedDB environments (e.g., jsdom tests).
 */
export async function initTinyBaseVault(): Promise<void> {
  if (initialized) return;
  initialized = true;

  if (typeof indexedDB === 'undefined') {
    seedStoreIfEmpty(vaultStore);
    return;
  }

  try {
    const persister = createIndexedDbPersister(vaultStore, 'cloaknote_vault_v1');
    await persister.load();
    seedStoreIfEmpty(vaultStore);
    await persister.startAutoSave();
  } catch {
    seedStoreIfEmpty(vaultStore);
  }
}

export function useNotesList(): NoteRecord[] {
  const table = useTable('notes', vaultStore);
  return Object.entries(table)
    .map(([id, row]) => rowToNote(id, row))
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export function createVaultNote(vault: VaultScope = 'local'): NoteRecord {
  const now = Date.now();
  const id = `note-${now}-${Math.random().toString(36).slice(2, 6)}`;
  const note: NoteRecord = {
    id,
    title: vault === 'local' ? 'Untitled Private Note' : 'Untitled Synced Note',
    content: '',
    vault,
    tags: vault === 'local' ? ['private'] : ['synced'],
    createdAt: now,
    updatedAt: now,
  };
  vaultStore.setRow('notes', id, noteToRow(note));
  return note;
}

export function updateVaultNote(
  id: string,
  patch: Partial<Omit<NoteRecord, 'id' | 'createdAt'>>,
): NoteRecord | null {
  if (!vaultStore.hasRow('notes', id)) return null;
  const current = rowToNote(id, vaultStore.getRow('notes', id));
  const next: NoteRecord = {
    ...current,
    ...patch,
    updatedAt: patch.updatedAt ?? Date.now(),
  };
  vaultStore.setRow('notes', id, noteToRow(next));
  return next;
}

export function deleteVaultNote(id: string): void {
  vaultStore.delRow('notes', id);
}

export function upsertSyncedNotes(remoteNotes: NoteRecord[]): void {
  if (remoteNotes.length === 0) return;
  vaultStore.transaction(() => {
    for (const remote of remoteNotes) {
      if (vaultStore.hasRow('notes', remote.id)) {
        const local = rowToNote(remote.id, vaultStore.getRow('notes', remote.id));
        if (local.updatedAt >= remote.updatedAt) continue;
      }
      vaultStore.setRow('notes', remote.id, noteToRow(remote));
    }
  });
}
