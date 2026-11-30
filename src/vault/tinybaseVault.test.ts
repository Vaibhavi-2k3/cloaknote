import { beforeEach, describe, expect, it } from 'vitest';
import { createStore } from 'tinybase';
import { createIndexedDbPersister } from 'tinybase/persisters/persister-indexed-db';
import { useAppStore } from '../store/useAppStore';
import type { NoteRecord } from '../types/cloaknote';
import {
  accountNotesTable,
  accountQueueTable,
  acknowledgeSyncOperation,
  createVaultNote,
  deleteVaultNote,
  flushVaultPersistence,
  getAccountNote,
  getPendingSyncOperations,
  getVisibleNotes,
  initTinyBaseVault,
  reconcileSyncedNotes,
  seedStoreIfEmpty,
  updateVaultNote,
  vaultStore,
} from './tinybaseVault';

describe('tinybaseVault', () => {
  const account = 'project-a:alice';
  const signIn = (key: string | null) => useAppStore.getState().setAuthSession(key ? {
    uid: key.split(':')[1], email: null, displayName: null, isAnonymous: false,
  } : null, key);

  beforeEach(async () => {
    await initTinyBaseVault();
    vaultStore.delTables();
    seedStoreIfEmpty(vaultStore);
    signIn(account);
  });

  it('keeps seed notes private until explicitly assigned to a signed-in account', () => {
    const ids = vaultStore.getRowIds('notes');
    expect(ids.length).toBeGreaterThanOrEqual(3);
    expect(getVisibleNotes().every((note) => note.vault === 'local')).toBe(true);
  });

  it('creates, updates, toggles vault scope, and deletes a note', () => {
    const note = createVaultNote('local');
    expect(note.vault).toBe('local');
    expect(vaultStore.hasRow('notes', note.id)).toBe(true);

    const updated = updateVaultNote(note.id, {
      title: 'Board Memo',
      content: 'Draft budget $45,000',
      vault: 'synced',
    });
    expect(updated?.title).toBe('Board Memo');
    expect(updated?.vault).toBe('synced');
    expect(vaultStore.hasRow('notes', note.id)).toBe(false);
    expect(getAccountNote(account, note.id)?.content).toBe('Draft budget $45,000');

    deleteVaultNote(note.id);
    expect(vaultStore.hasRow('notes', note.id)).toBe(false);
    expect(getPendingSyncOperations(account)[0].operation).toBe('delete');
  });

  it('isolates cached notes and queued edits by both project and account', () => {
    const note = createVaultNote('synced');
    updateVaultNote(note.id, { content: 'Alice confidential note' });
    signIn('project-a:bob');
    expect(getVisibleNotes().some((item) => item.id === note.id)).toBe(false);
    expect(getPendingSyncOperations('project-a:bob')).toEqual([]);
    signIn('project-b:alice');
    expect(getVisibleNotes().some((item) => item.id === note.id)).toBe(false);
    signIn(null);
    expect(getVisibleNotes().some((item) => item.id === note.id)).toBe(false);
    expect(() => createVaultNote('synced')).toThrow(/Sign in/);
    signIn(account);
    expect(getVisibleNotes().find((item) => item.id === note.id)?.content).toBe('Alice confidential note');
    expect(getPendingSyncOperations(account)).toHaveLength(1);
  });

  it('keeps the synced label until cloud removal succeeds, then preserves the latest local edits', () => {
    const note = createVaultNote('synced');
    acknowledgeSyncOperation(account, getPendingSyncOperations(account)[0]);
    updateVaultNote(note.id, { vault: 'local' });
    expect(getAccountNote(account, note.id)?.cloudRemovalPending).toBe(true);
    expect(getVisibleNotes().find((item) => item.id === note.id)?.vault).toBe('synced');
    updateVaultNote(note.id, { content: 'Edited while deletion was pending' });
    const operation = getPendingSyncOperations(account)[0];
    expect(operation.operation).toBe('make-local');
    acknowledgeSyncOperation(account, operation);
    expect(getAccountNote(account, note.id)).toBeNull();
    expect(getVisibleNotes().find((item) => item.id === note.id)).toMatchObject({
      vault: 'local', content: 'Edited while deletion was pending', cloudRemovalPending: false,
    });
  });

  it('does not acknowledge edits made while a previous version is uploading', () => {
    const note = createVaultNote('synced');
    const uploading = getPendingSyncOperations(account)[0];
    updateVaultNote(note.id, { content: 'Newer edit' });
    acknowledgeSyncOperation(account, uploading);
    expect(getPendingSyncOperations(account)).toHaveLength(1);
    expect(getPendingSyncOperations(account)[0].revision).not.toBe(uploading.revision);
  });

  it('reconciles server deletions without removing dirty notes or resurrecting deleted notes', () => {
    const clean = createVaultNote('synced');
    acknowledgeSyncOperation(account, getPendingSyncOperations(account)[0]);
    const dirty = createVaultNote('synced');
    reconcileSyncedNotes(account, [], false);
    expect(getAccountNote(account, clean.id)).not.toBeNull();
    reconcileSyncedNotes(account, [], true);
    expect(getAccountNote(account, clean.id)).toBeNull();
    expect(getAccountNote(account, dirty.id)).not.toBeNull();
    deleteVaultNote(dirty.id);
    reconcileSyncedNotes(account, [dirty], true);
    expect(getAccountNote(account, dirty.id)).toBeNull();
  });

  it('receives remote updates without exposing another account or overwriting private drafts', () => {
    const privateDraft = getVisibleNotes()[0];
    const remote: NoteRecord = { ...privateDraft, vault: 'synced', content: 'Remote content', updatedAt: Date.now() + 1 };
    reconcileSyncedNotes(account, [remote], true);
    const notes = getVisibleNotes();
    expect(notes.find((note) => note.id === remote.id)?.content).toBe('Remote content');
    expect(notes.some((note) => note.content === privateDraft.content && note.vault === 'local')).toBe(true);
    signIn('project-a:bob');
    expect(getVisibleNotes().some((note) => note.content === 'Remote content')).toBe(false);
  });

  it('persists account-scoped notes and deletion tombstones in IndexedDB', async () => {
    const kept = createVaultNote('synced');
    const deleted = createVaultNote('synced');
    deleteVaultNote(deleted.id);
    await flushVaultPersistence();
    expect(useAppStore.getState().storageError).toBeNull();
    const restored = createStore();
    const reader = createIndexedDbPersister(restored, 'cloaknote_vault_v1');
    try {
      await reader.load();
      expect(restored.hasRow(accountNotesTable(account), kept.id)).toBe(true);
      expect(restored.getCell(accountQueueTable(account), deleted.id, 'operation')).toBe('delete');
      expect(restored.getValue('vaultInitialized')).toBe(true);
    } finally { await reader.destroy(); }
  });
});
