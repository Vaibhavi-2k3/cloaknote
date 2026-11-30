import { beforeEach, expect, it } from 'vitest';
import type { TelemetryEntry } from '../types/cloaknote';
import { useAppStore } from './useAppStore';

const session = (uid: string | null) => useAppStore.getState().setAuthSession(uid ? {
  uid, email: null, displayName: null, isAnonymous: false,
} : null, uid ? `project:${uid}` : null);
const entry: TelemetryEntry = {
  id: 'private-run', timestamp: 1, noteId: 'private-note', noteTitle: 'Confidential title',
  action: 'summarize', requestedMode: 'ONLY_ON_DEVICE', inferenceSource: 'ON_DEVICE',
  modelName: 'Nano', latencyMs: 10, piiRedactedCount: 0, offlineAtRun: true,
  simulatedNoNano: false, outputPreview: 'Confidential output',
};

beforeEach(() => {
  localStorage.clear();
  session(null);
  useAppStore.getState().clearTelemetry();
});

it('isolates persisted telemetry and clears active AI output when accounts change', () => {
  session('alice');
  useAppStore.getState().addTelemetryEntry(entry);
  useAppStore.getState().setLatestOutput({
    noteId: 'private-note', title: 'Confidential title', content: 'Confidential output',
    source: 'ON_DEVICE', modelName: 'Nano', latencyMs: 10, matches: [], actionLabel: 'summarize',
  });
  session('bob');
  expect(useAppStore.getState().telemetry).toEqual([]);
  expect(useAppStore.getState().latestOutput).toBeNull();
  useAppStore.getState().clearTelemetry();
  session('alice');
  expect(useAppStore.getState().telemetry).toEqual([entry]);
  session(null);
  expect(useAppStore.getState().telemetry).toEqual([]);
});
