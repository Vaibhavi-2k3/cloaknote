import { beforeEach, describe, expect, it } from 'vitest';
import {
  createVaultNote,
  deleteVaultNote,
  seedStoreIfEmpty,
  updateVaultNote,
  vaultStore,
} from './tinybaseVault';

describe('tinybaseVault', () => {
  beforeEach(() => {
    vaultStore.delTables();
    seedStoreIfEmpty(vaultStore);
  });

  it('seeds initial private and synced notes when empty', () => {
    const ids = vaultStore.getRowIds('notes');
    expect(ids.length).toBeGreaterThanOrEqual(3);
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

    deleteVaultNote(note.id);
    expect(vaultStore.hasRow('notes', note.id)).toBe(false);
  });
});
