import { Cloud, ImagePlus, Lock, ShieldAlert, ShieldCheck, Trash2 } from 'lucide-react';
import { useMemo, useRef, type ChangeEvent } from 'react';
import { deleteSyncedNoteFromFirestore } from '../services/cloudSync';
import { useAppStore } from '../store/useAppStore';
import type { NoteRecord } from '../types/cloaknote';
import { renderSafeMarkdown } from '../utils/markdown';
import { scrubSensitiveData } from '../utils/piiShield';
import { deleteVaultNote, updateVaultNote } from '../vault/tinybaseVault';
import styles from './NoteEditor.module.css';

interface NoteEditorProps {
  note: NoteRecord | undefined;
  allNotes: NoteRecord[];
  onImageExtract: (file: File) => void;
}

export function NoteEditor({ note, allNotes, onImageExtract }: NoteEditorProps) {
  const {
    editorView,
    setEditorView,
    setSelectedNoteId,
    authUser,
    remoteConfig,
    isRunningAI,
  } = useAppStore();

  const fileInputRef = useRef<HTMLInputElement>(null);

  const piiAnalysis = useMemo(
    () => (note ? scrubSensitiveData(note.content) : { scrubbedText: '', matches: [] }),
    [note],
  );

  const renderedHtml = useMemo(
    () => (note ? renderSafeMarkdown(note.content) : ''),
    [note],
  );

  if (!note) {
    return (
      <section className={styles.editorPane}>
        <div className={styles.emptyPane}>
          Select a note from the sidebar or create a new private draft.
        </div>
      </section>
    );
  }

  const wordCount = note.content.trim()
    ? note.content.trim().split(/\s+/).length
    : 0;
  const charCount = note.content.length;
  const overLocalLimit = charCount > remoteConfig.onDeviceCharLimit;

  const handleDelete = async () => {
    const remaining = allNotes.filter((n) => n.id !== note.id);
    deleteVaultNote(note.id);
    if (note.vault === 'synced' && authUser) {
      await deleteSyncedNoteFromFirestore(authUser.uid, note.id).catch(() => {});
    }
    setSelectedNoteId(remaining[0]?.id ?? '');
  };

  const handleToggleVault = () => {
    const nextVault = note.vault === 'local' ? 'synced' : 'local';
    updateVaultNote(note.id, {
      vault: nextVault,
      tags:
        nextVault === 'local'
          ? [...new Set([...note.tags.filter((t) => t !== 'synced'), 'private'])]
          : [...new Set([...note.tags.filter((t) => t !== 'private'), 'synced'])],
    });
  };

  const handleImageFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onImageExtract(file);
    }
    e.target.value = '';
  };

  return (
    <section className={styles.editorPane}>
      <div className={styles.editorHeader}>
        <div className={styles.titleRow}>
          <input
            type="text"
            className={styles.titleInput}
            value={note.title}
            placeholder="Untitled Note"
            onChange={(e) => updateVaultNote(note.id, { title: e.target.value })}
            aria-label="Note title"
          />

          <div className={styles.headerControls}>
            <button
              type="button"
              className={`${styles.vaultSwitch} ${
                note.vault === 'local'
                  ? styles.vaultSwitchLocal
                  : styles.vaultSwitchSynced
              }`}
              onClick={handleToggleVault}
              title={
                note.vault === 'local'
                  ? 'Stored strictly in browser IndexedDB (never uploaded to Firestore). Click to switch to Synced.'
                  : 'Synced to Cloud Firestore when signed in. Click to make Local-Only.'
              }
            >
              {note.vault === 'local' ? (
                <>
                  <Lock size={12} /> Local Vault
                </>
              ) : (
                <>
                  <Cloud size={12} /> Firestore Sync
                </>
              )}
            </button>

            <div className={styles.viewSegmented} role="group" aria-label="Editor view">
              {(['split', 'write', 'preview'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  className={`${styles.viewBtn} ${
                    editorView === mode ? styles.viewBtnActive : ''
                  }`}
                  onClick={() => setEditorView(mode)}
                >
                  {mode[0].toUpperCase() + mode.slice(1)}
                </button>
              ))}
            </div>

            <button
              type="button"
              className={`${styles.iconAction} ${styles.dangerAction}`}
              onClick={() => void handleDelete()}
              title="Delete note"
              aria-label="Delete note"
            >
              <Trash2 size={14} />
            </button>
          </div>
        </div>

        <div className={styles.metaRow}>
          <div
            className={`${styles.shieldSummary} ${
              piiAnalysis.matches.length === 0 ? styles.shieldClean : ''
            }`}
          >
            {piiAnalysis.matches.length > 0 ? (
              <>
                <ShieldAlert size={13} />
                <span>
                  {piiAnalysis.matches.length} sensitive token
                  {piiAnalysis.matches.length === 1 ? '' : 's'} detected locally (
                  {piiAnalysis.matches
                    .slice(0, 3)
                    .map((m) => m.token)
                    .join(', ')}
                  {piiAnalysis.matches.length > 3 ? '…' : ''})
                </span>
              </>
            ) : (
              <>
                <ShieldCheck size={13} />
                <span>No raw secrets or PII patterns detected</span>
              </>
            )}
          </div>

          <div className={styles.stats}>
            <span>
              {wordCount} words · {charCount.toLocaleString()} chars
              {overLocalLimit ? ' (above local budget → cloud auto-escalate)' : ''}
            </span>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              hidden
              onChange={handleImageFileChange}
            />
            <button
              type="button"
              className={styles.uploadBtn}
              disabled={isRunningAI}
              onClick={() => fileInputRef.current?.click()}
              title="Upload a whiteboard, receipt, or handwritten image for Cloud Gemini multimodal extraction"
            >
              <ImagePlus size={13} />
              Image → Note
            </button>
          </div>
        </div>
      </div>

      <div
        className={
          editorView === 'split' ? styles.splitBody : styles.singleBody
        }
      >
        {(editorView === 'split' || editorView === 'write') && (
          <div className={styles.writeColumn}>
            <div className={styles.columnLabel}>Markdown Source</div>
            <textarea
              className={styles.markdownInput}
              value={note.content}
              placeholder="Write private notes, meeting drafts, or incident logs in Markdown…"
              onChange={(e) =>
                updateVaultNote(note.id, { content: e.target.value })
              }
              aria-label="Markdown note content"
            />
          </div>
        )}

        {(editorView === 'split' || editorView === 'preview') && (
          <div className={styles.previewColumn}>
            <div className={styles.columnLabel}>Editorial Preview</div>
            <div
              className={`${styles.previewScroll} markdown-prose`}
              dangerouslySetInnerHTML={{ __html: renderedHtml }}
            />
          </div>
        )}
      </div>
    </section>
  );
}
