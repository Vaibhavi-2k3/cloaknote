import type { NoteRecord } from '../types/cloaknote';

export function buildCrossNoteCorpus(notes: NoteRecord[]): string {
  return notes.map((note, index) =>
    `### Note ${index + 1}: ${note.title || 'Untitled'} [${note.vault.toUpperCase()}]\n${note.content.trim()}`,
  ).join('\n\n---\n\n');
}
