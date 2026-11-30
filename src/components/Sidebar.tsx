import { Cloud, Lock, Plus, Search } from 'lucide-react';
import { useMemo } from 'react';
import { useAppStore } from '../store/useAppStore';
import type { NoteRecord, VaultScope } from '../types/cloaknote';
import { scrubSensitiveData } from '../utils/piiShield';
import { createVaultNote } from '../vault/tinybaseVault';
import styles from './Sidebar.module.css';

interface SidebarProps {
  notes: NoteRecord[];
}

function formatRelativeTime(timestamp: number): string {
  const diffMin = Math.max(1, Math.round((Date.now() - timestamp) / 60000));
  if (diffMin < 60) return `${diffMin}m`;
  const diffHrs = Math.round(diffMin / 60);
  if (diffHrs < 24) return `${diffHrs}h`;
  return `${Math.round(diffHrs / 24)}d`;
}

export function Sidebar({ notes }: SidebarProps) {
  const {
    selectedNoteId,
    setSelectedNoteId,
    vaultFilter,
    setVaultFilter,
    searchQuery,
    setSearchQuery,
    vaultAccountKey,
    storageError,
  } = useAppStore();

  const filteredNotes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return notes.filter((note) => {
      if (vaultFilter !== 'all' && note.vault !== vaultFilter) return false;
      if (!q) return true;
      return (
        note.title.toLowerCase().includes(q) ||
        note.content.toLowerCase().includes(q) ||
        note.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [notes, vaultFilter, searchQuery]);

  const handleCreate = (vault: VaultScope) => {
    const created = createVaultNote(vault);
    setSelectedNoteId(created.id);
  };

  return (
    <aside className={styles.sidebar}>
      <div className={styles.header}>
        <div className={styles.createRow}>
          <button
            type="button"
            className={`${styles.newBtn} ${styles.newBtnPrimary}`}
            onClick={() => handleCreate('local')}
          >
            <Plus size={13} />
            Private
          </button>
          <button
            type="button"
              className={styles.newBtn}
              disabled={!vaultAccountKey}
              title={vaultAccountKey ? 'Create a synced note' : 'Sign in to create synced notes'}
            onClick={() => handleCreate('synced')}
          >
            <Plus size={13} />
            Synced
          </button>
        </div>

        <div className={styles.searchWrap}>
          <Search size={13} className={styles.searchIcon} />
          <input
            type="search"
            className={styles.searchInput}
            placeholder="Search notes or tags…"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label="Search notes"
          />
        </div>

        <div className={styles.filterTabs} role="tablist" aria-label="Vault filter">
          {(['all', 'local', 'synced'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={vaultFilter === tab}
              className={`${styles.filterTab} ${
                vaultFilter === tab ? styles.filterTabActive : ''
              }`}
              onClick={() => setVaultFilter(tab)}
            >
              {tab === 'all' ? 'All' : tab === 'local' ? 'Private' : 'Synced'}
            </button>
          ))}
        </div>
      </div>

      <div className={styles.list}>
        {filteredNotes.length === 0 ? (
          <div className={styles.emptyState}>
            No matching notes. Create a private or synced note above.
          </div>
        ) : (
          filteredNotes.map((note) => {
            const piiCount = scrubSensitiveData(note.content).matches.length;
            const isActive = note.id === selectedNoteId;
            return (
              <button
                key={note.id}
                type="button"
                className={`${styles.noteItem} ${
                  isActive ? styles.noteItemActive : ''
                }`}
                onClick={() => setSelectedNoteId(note.id)}
              >
                <div className={styles.noteTitle}>
                  {note.title || 'Untitled Note'}
                </div>
                <div className={styles.noteMeta}>
                  <span className={styles.metaBadges}>
                    <span
                      className={`${styles.vaultBadge} ${
                        note.vault === 'local'
                          ? styles.vaultLocal
                          : styles.vaultSynced
                      }`}
                    >
                      {note.vault === 'local' ? (
                        <>
                          <Lock size={11} /> Local
                        </>
                      ) : (
                        <>
                          <Cloud size={11} /> Synced
                        </>
                      )}
                    </span>
                    {piiCount > 0 && (
                      <span className={styles.piiCount}>{piiCount} PII</span>
                    )}
                  </span>
                  <span>{formatRelativeTime(note.updatedAt)}</span>
                </div>
              </button>
            );
          })
        )}
      </div>

      <div className={styles.footer}>
        <span>{storageError ? 'In-memory storage' : 'TinyBase IndexedDB'}</span>
        <span>{notes.length} notes</span>
      </div>
    </aside>
  );
}
