import { expect, it, vi } from 'vitest';
import { useAppStore } from '../store/useAppStore';
import { getVisibleNotes, initTinyBaseVault } from './tinybaseVault';

vi.mock('tinybase/persisters/persister-indexed-db', () => ({
  createIndexedDbPersister: () => { throw new Error('Storage access denied'); },
}));

it('exposes storage initialization failures while keeping in-memory editing available', async () => {
  await initTinyBaseVault();
  expect(useAppStore.getState().storageError).toMatch(/may be lost/);
  expect(useAppStore.getState().vaultReady).toBe(true);
  expect(getVisibleNotes().length).toBeGreaterThan(0);
});
