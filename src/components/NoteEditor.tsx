import { Cloud, ImagePlus, Lock, ShieldAlert, ShieldCheck, Trash2 } from 'lucide-react';
import { useMemo, useRef, type ChangeEvent } from 'react';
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
    vaultAccountKey,
    routingMode,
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
          Select a note or create a new private note on the left.
        </div>
      </section>
    );
  }

  const wordCount = note.content.trim()
    ? note.content.trim().split(/\s+/).length
    : 0;

  const handleDelete = () => {
    const remaining = allNotes.filter((n) => n.id !== note.id);
    deleteVaultNote(note.id);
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
    if (file) onImageExtract(file);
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
              disabled={note.cloudRemovalPending || (note.vault === 'local' && !vaultAccountKey)}
              title={
                note.cloudRemovalPending ? 'Cloud deletion is queued. This note becomes local after the server confirms removal.'
                  : note.vault === 'local'
                    ? vaultAccountKey ? 'Stored in this browser. Click to enable Firestore sync.' : 'Sign in to enable Firestore sync.'
                    : 'Click to remove the cloud copy and keep this note locally.'
              }
            >
              {note.vault === 'local' ? (
                <>
                  <Lock size={12} /> Local
                </>
              ) : (
                <>
                  <Cloud size={12} /> {note.cloudRemovalPending ? 'Cloud removal pending' : 'Synced'}
                </>
              )}
            </button>

            <div className={styles.viewSegmented} role="group" aria-label="Editor view">
              {(['write', 'preview', 'split'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  className={`${styles.viewBtn} ${
                    editorView === mode ? styles.viewBtnActive : ''
                  }`}
                  onClick={() => setEditorView(mode)}
                >
                  {mode === 'write' ? 'Edit' : mode === 'preview' ? 'Read' : 'Split'}
                </button>
              ))}
            </div>

            <button
              type="button"
              className={`${styles.iconAction} ${styles.dangerAction}`}
              onClick={handleDelete}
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
                  {piiAnalysis.matches.length} sensitive item
                  {piiAnalysis.matches.length === 1 ? '' : 's'} detected locally
                </span>
              </>
            ) : (
              <>
                <ShieldCheck size={13} />
                <span>No secrets detected</span>
              </>
            )}
          </div>

          <div className={styles.stats}>
            <span>{wordCount} words</span>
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
              disabled={isRunningAI || routingMode === 'ONLY_ON_DEVICE'}
              onClick={() => fileInputRef.current?.click()}
              title="Upload an image to extract text notes using Cloud Gemini"
            >
              <ImagePlus size={13} />
              Scan Image (Cloud)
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
            {editorView === 'split' && (
              <div className={styles.columnLabel}>Markdown</div>
            )}
            <textarea
              className={styles.markdownInput}
              value={note.content}
              placeholder="Write your note here…"
              onChange={(e) =>
                updateVaultNote(note.id, { content: e.target.value })
              }
              aria-label="Markdown note content"
            />
          </div>
        )}

        {(editorView === 'split' || editorView === 'preview') && (
          <div className={styles.previewColumn}>
            {editorView === 'split' && (
              <div className={styles.columnLabel}>Preview</div>
            )}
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
