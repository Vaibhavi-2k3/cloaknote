import { useMemo } from 'react';
import { createStore, type Row, type Store } from 'tinybase';
import { createIndexedDbPersister, type IndexedDbPersister } from 'tinybase/persisters/persister-indexed-db';
import { useTable } from 'tinybase/ui-react';
import { SEED_NOTES } from '../data/seedNotes';
import { useAppStore } from '../store/useAppStore';
import type { NoteRecord, VaultScope } from '../types/cloaknote';

export const vaultStore: Store = createStore();
export const accountNotesTable = (accountKey: string) => `account-notes:${accountKey}`;
export const accountQueueTable = (accountKey: string) => `sync-queue:${accountKey}`;
let initialization: Promise<void> | null = null;
let persister: IndexedDbPersister | null = null;

export interface PendingSyncOperation {
  noteId: string;
  operation: 'upsert' | 'delete' | 'make-local';
  revision: string;
}

function rowToNote(id: string, row: Row): NoteRecord {
  let tags: string[] = [];
  try {
    const parsed: unknown = JSON.parse(String(row.tagsJson ?? '[]'));
    if (Array.isArray(parsed)) tags = parsed.map(String);
  } catch { /* Keep a readable note even if its tags are malformed. */ }
  return {
    id, title: String(row.title ?? 'Untitled Note'), content: String(row.content ?? ''),
    vault: row.vault === 'synced' ? 'synced' : 'local', tags,
    createdAt: Number(row.createdAt ?? Date.now()), updatedAt: Number(row.updatedAt ?? Date.now()),
    lastSummary: row.lastSummary ? String(row.lastSummary) : undefined,
    syncedAt: typeof row.syncedAt === 'number' ? row.syncedAt : undefined,
    cloudRemovalPending: row.cloudRemovalPending === true,
  };
}

function noteToRow(note: NoteRecord): Row {
  return {
    title: note.title, content: note.content, vault: note.vault,
    tagsJson: JSON.stringify(note.tags), createdAt: note.createdAt, updatedAt: note.updatedAt,
    lastSummary: note.lastSummary ?? '', syncedAt: note.syncedAt ?? 0,
    cloudRemovalPending: note.cloudRemovalPending ?? false,
  };
}

function privateNote(note: NoteRecord): NoteRecord {
  return { ...note, vault: 'local', syncedAt: undefined, cloudRemovalPending: false,
    tags: [...new Set([...note.tags.filter((tag) => tag !== 'synced'), 'private'])] };
}

export function seedStoreIfEmpty(targetStore: Store = vaultStore): void {
  if (targetStore.getRowIds('notes').length > 0) return;
  targetStore.transaction(() => {
    for (const note of SEED_NOTES) targetStore.setRow('notes', note.id, noteToRow(privateNote(note)));
  });
}

export function reportPersistenceFailure(error?: unknown): void {
  const detail = error instanceof Error ? ` ${error.message}` : '';
  useAppStore.getState().setStorageError(
    `Browser storage is unavailable or could not be saved. Recent edits may be lost when this page closes.${detail}`,
  );
}

function checkIndexedDbStorage(): Promise<void> {
  // TinyBase intentionally suppresses load errors. Verify readable storage before loading
  // so an inaccessible existing vault cannot be silently replaced with seed data.
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('cloaknote_vault_v1', 2);
    let blocked = false;
    request.onblocked = () => {
      blocked = true;
      reject(new Error('Close other CloakNote tabs to upgrade browser storage.'));
    };
    request.onerror = () => reject(request.error);
    request.onupgradeneeded = () => {
      for (const name of ['t', 'v']) {
        if (!request.result.objectStoreNames.contains(name)) {
          request.result.createObjectStore(name, { keyPath: 'k' });
        }
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      if (blocked) { db.close(); return; }
      try {
        const transaction = db.transaction(['t', 'v'], 'readonly');
        transaction.objectStore('t').getAll();
        transaction.objectStore('v').getAll();
        transaction.oncomplete = () => { db.close(); resolve(); };
        transaction.onabort = () => { db.close(); reject(transaction.error); };
      } catch (error) { db.close(); reject(error); }
    };
  });
}

/** Shares the initialization promise so auth/sync cannot race the IndexedDB load. */
export function initTinyBaseVault(): Promise<void> {
  if (initialization) return initialization;
  initialization = (async () => {
    let failed = false;
    if (typeof indexedDB === 'undefined') {
      failed = true;
      reportPersistenceFailure();
    } else {
      try {
        await checkIndexedDbStorage();
        persister = createIndexedDbPersister(vaultStore, 'cloaknote_vault_v1', undefined, (error: unknown) => {
          failed = true;
          reportPersistenceFailure(error);
        });
        await persister.load();
      } catch (error) {
        failed = true;
        reportPersistenceFailure(error);
      }
    }
    // Old unscoped synced notes have no verifiable owner: preserve them as private drafts.
    vaultStore.transaction(() => {
      for (const id of vaultStore.getRowIds('notes')) {
        const note = rowToNote(id, vaultStore.getRow('notes', id));
        if (note.vault === 'synced') {
          vaultStore.delRow('notes', id);
          const recovered = { ...privateNote(note), id: `note-${crypto.randomUUID()}` };
          vaultStore.setRow('notes', recovered.id, noteToRow(recovered));
        }
      }
      if (!vaultStore.getValue('vaultInitialized')) {
        seedStoreIfEmpty();
        vaultStore.setValue('vaultInitialized', true);
      }
    });
    if (!failed && persister) {
      try { await persister.startAutoSave(); } catch { reportPersistenceFailure(); }
    }
    useAppStore.getState().setVaultReady(true);
  })();
  return initialization;
}

export async function flushVaultPersistence(): Promise<void> {
  if (!persister) return;
  void persister.save();
  // save() can return before an already-running autosave has drained its queue.
  await new Promise<void>((resolve) => {
    void persister!.schedule(async () => { resolve(); });
  });
}

export function getAccountNote(accountKey: string, id: string): NoteRecord | null {
  const table = accountNotesTable(accountKey);
  return vaultStore.hasRow(table, id) ? rowToNote(id, vaultStore.getRow(table, id)) : null;
}

export function getVisibleNotes(): NoteRecord[] {
  const accountKey = useAppStore.getState().vaultAccountKey;
  const tables = accountKey ? ['notes', accountNotesTable(accountKey)] : ['notes'];
  return tables.flatMap((table) => Object.entries(vaultStore.getTable(table))
    .map(([id, row]) => rowToNote(id, row))).sort((a, b) => b.updatedAt - a.updatedAt);
}

export function useNotesList(): NoteRecord[] {
  const accountKey = useAppStore((state) => state.vaultAccountKey);
  const local = useTable('notes', vaultStore);
  const synced = useTable(accountKey ? accountNotesTable(accountKey) : 'signed-out', vaultStore);
  return useMemo(() => [...Object.entries(local), ...Object.entries(synced)]
    .map(([id, row]) => rowToNote(id, row)).sort((a, b) => b.updatedAt - a.updatedAt), [local, synced]);
}

function requireAccount(): string {
  const account = useAppStore.getState().vaultAccountKey;
  if (!account) throw new Error('Sign in before adding a note to the synced vault.');
  return account;
}

function queueOperation(account: string, noteId: string, operation: PendingSyncOperation['operation']): void {
  vaultStore.setRow(accountQueueTable(account), noteId, { operation, revision: crypto.randomUUID() });
}

function findNoteTable(id: string): string | null {
  const account = useAppStore.getState().vaultAccountKey;
  if (account && vaultStore.hasRow(accountNotesTable(account), id)) return accountNotesTable(account);
  return vaultStore.hasRow('notes', id) ? 'notes' : null;
}

export function createVaultNote(vault: VaultScope = 'local'): NoteRecord {
  const account = vault === 'synced' ? requireAccount() : null;
  const now = Date.now();
  const note: NoteRecord = {
    id: `note-${crypto.randomUUID()}`, title: vault === 'local' ? 'Untitled Private Note' : 'Untitled Synced Note',
    content: '', vault, tags: [vault === 'local' ? 'private' : 'synced'], createdAt: now, updatedAt: now,
  };
  vaultStore.transaction(() => {
    vaultStore.setRow(account ? accountNotesTable(account) : 'notes', note.id, noteToRow(note));
    if (account) queueOperation(account, note.id, 'upsert');
  });
  return note;
}

export function updateVaultNote(id: string, patch: Partial<Omit<NoteRecord, 'id' | 'createdAt'>>): NoteRecord | null {
  const table = findNoteTable(id);
  if (!table) return null;
  const current = rowToNote(id, vaultStore.getRow(table, id));
  const next = { ...current, ...patch, updatedAt: patch.updatedAt ?? Math.max(Date.now(), current.updatedAt + 1) };
  const account = next.vault === 'synced' || current.vault === 'synced' ? requireAccount() : null;
  vaultStore.transaction(() => {
    if (current.vault === 'synced' && next.vault === 'local') {
      // Keep the synced label until remote deletion has actually been acknowledged.
      vaultStore.setRow(table, id, noteToRow({ ...next, vault: 'synced', cloudRemovalPending: true }));
      queueOperation(account!, id, 'make-local');
    } else {
      const destination = next.vault === 'synced' ? accountNotesTable(account!) : 'notes';
      if (destination !== table) vaultStore.delRow(table, id);
      vaultStore.setRow(destination, id, noteToRow(next));
      if (account) queueOperation(account, id, current.cloudRemovalPending ? 'make-local' : 'upsert');
    }
  });
  return rowToNote(id, vaultStore.getRow(findNoteTable(id)!, id));
}

export function deleteVaultNote(id: string): void {
  const table = findNoteTable(id);
  if (!table) return;
  vaultStore.transaction(() => {
    if (table !== 'notes') queueOperation(requireAccount(), id, 'delete');
    vaultStore.delRow(table, id);
  });
}

export function getPendingSyncOperations(account: string): PendingSyncOperation[] {
  return Object.entries(vaultStore.getTable(accountQueueTable(account))).map(([noteId, row]) => ({
    noteId, operation: row.operation as PendingSyncOperation['operation'], revision: String(row.revision),
  }));
}

export function acknowledgeSyncOperation(account: string, operation: PendingSyncOperation): void {
  const queue = accountQueueTable(account);
  if (vaultStore.getCell(queue, operation.noteId, 'revision') !== operation.revision) return;
  vaultStore.transaction(() => {
    const note = getAccountNote(account, operation.noteId);
    if (note && operation.operation === 'make-local') {
      const id = vaultStore.hasRow('notes', note.id) ? `note-${crypto.randomUUID()}` : note.id;
      vaultStore.setRow('notes', id, noteToRow({ ...privateNote(note), id }));
      vaultStore.delRow(accountNotesTable(account), note.id);
      if (useAppStore.getState().vaultAccountKey === account &&
          useAppStore.getState().selectedNoteId === note.id) useAppStore.getState().setSelectedNoteId(id);
    } else if (note && operation.operation === 'upsert') {
      vaultStore.setCell(accountNotesTable(account), note.id, 'syncedAt', Date.now());
    }
    vaultStore.delRow(queue, operation.noteId);
  });
}

/** Only server-confirmed snapshots can remove clean cached notes. Dirty edits/tombstones win locally. */
export function reconcileSyncedNotes(account: string, remoteNotes: NoteRecord[], serverConfirmed: boolean): void {
  const table = accountNotesTable(account);
  const queue = accountQueueTable(account);
  const remoteIds = new Set(remoteNotes.map((note) => note.id));
  vaultStore.transaction(() => {
    for (const remote of remoteNotes) {
      if (vaultStore.hasRow(queue, remote.id)) continue;
      if (vaultStore.hasRow('notes', remote.id)) {
        const id = `note-${crypto.randomUUID()}`;
        vaultStore.setRow('notes', id, vaultStore.getRow('notes', remote.id));
        vaultStore.delRow('notes', remote.id);
        if (useAppStore.getState().selectedNoteId === remote.id) useAppStore.getState().setSelectedNoteId(id);
      }
      const local = getAccountNote(account, remote.id);
      if (!local || remote.updatedAt >= local.updatedAt) {
        vaultStore.setRow(table, remote.id, noteToRow({ ...remote, vault: 'synced' }));
      }
    }
    if (serverConfirmed) {
      for (const id of vaultStore.getRowIds(table)) {
        if (!remoteIds.has(id) && !vaultStore.hasRow(queue, id)) vaultStore.delRow(table, id);
      }
    }
  });
}
