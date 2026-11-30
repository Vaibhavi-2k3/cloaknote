import {
  ArrowDownToLine,
  ChevronDown,
  ChevronUp,
  Layers,
  ListChecks,
  Loader2,
  Send,
  Shield,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { Fragment, useMemo, useState, type FormEvent } from 'react';
import { useAppStore } from '../store/useAppStore';
import type {
  HybridActionKind,
  NoteRecord,
  RoutingPreference,
} from '../types/cloaknote';
import { renderSafeMarkdown } from '../utils/markdown';
import { scrubSensitiveData } from '../utils/piiShield';
import { updateVaultNote } from '../vault/tinybaseVault';
import styles from './HybridInspector.module.css';

interface HybridInspectorProps {
  note: NoteRecord | undefined;
  notesCount: number;
  onRunAction: (action: HybridActionKind, question?: string) => Promise<void>;
}

const TOKEN_SPLIT_REGEX = /(\[(?:EMAIL|PHONE|SECRET|AMOUNT|ID|CARD|ENTITY)_\d+\])/g;

function renderHighlightedPayload(text: string) {
  const parts = text.split(TOKEN_SPLIT_REGEX);
  return parts.map((part, idx) =>
    idx % 2 === 1 ? (
      <span key={`${part}-${idx}`} className={styles.tokenHighlight}>
        {part}
      </span>
    ) : (
      <Fragment key={idx}>{part}</Fragment>
    ),
  );
}

const MODE_OPTIONS: Array<{
  id: RoutingPreference;
  label: string;
}> = [
  { id: 'PREFER_ON_DEVICE', label: 'Auto: On-device first (PREFER_ON_DEVICE)' },
  { id: 'ONLY_ON_DEVICE', label: 'Strict Local only (ONLY_ON_DEVICE)' },
  { id: 'PREFER_IN_CLOUD', label: 'Cloud first (PREFER_IN_CLOUD)' },
  { id: 'ONLY_IN_CLOUD', label: 'Cloud only (ONLY_IN_CLOUD)' },
];

export function HybridInspector({
  note,
  notesCount,
  onRunAction,
}: HybridInspectorProps) {
  const {
    routingMode,
    setRoutingMode,
    shieldBeforeCloud,
    setShieldBeforeCloud,
    isRunningAI,
    activeRunStep,
    aiError,
    latestOutput: storedOutput,
    telemetry,
    clearTelemetry,
  } = useAppStore();

  const [activeTab, setActiveTab] = useState<'studio' | 'telemetry'>('studio');
  const [question, setQuestion] = useState('');
  const [showPayload, setShowPayload] = useState(false);
  const latestOutput = storedOutput && (storedOutput.noteId === note?.id || storedOutput.noteId === 'workspace-all')
    ? storedOutput : null;

  const piiCount = useMemo(
    () => (note ? scrubSensitiveData(note.content).matches.length : 0),
    [note],
  );

  const renderedOutputHtml = useMemo(
    () => (latestOutput ? renderSafeMarkdown(latestOutput.content) : ''),
    [latestOutput],
  );

  const metrics = useMemo(() => {
    const onDeviceRuns = telemetry.filter((t) => t.inferenceSource === 'ON_DEVICE');
    const cloudRuns = telemetry.filter((t) => t.inferenceSource === 'IN_CLOUD');
    const totalPii = telemetry.reduce((sum, t) => sum + t.piiRedactedCount, 0);
    const avgLocalMs =
      onDeviceRuns.length > 0
        ? Math.round(
            onDeviceRuns.reduce((sum, t) => sum + t.latencyMs, 0) /
              onDeviceRuns.length,
          )
        : 0;
    return {
      onDeviceCount: onDeviceRuns.length,
      cloudCount: cloudRuns.length,
      totalPii,
      avgLocalMs,
    };
  }, [telemetry]);

  const handleAskSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!question.trim() || !note || isRunningAI) return;
    void onRunAction('ask-note', question.trim());
    setQuestion('');
  };

  const handleAppendToNote = () => {
    if (!note || !latestOutput) return;
    const separator = note.content.trim() ? '\n\n---\n\n' : '';
    const block = `### ${latestOutput.title}\n${latestOutput.content}`;
    updateVaultNote(note.id, {
      content: `${note.content}${separator}${block}`,
      lastSummary: latestOutput.content.slice(0, 280),
    });
  };

  return (
    <aside className={styles.inspector}>
      <div className={styles.tabBar} role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'studio'}
          className={`${styles.tabBtn} ${
            activeTab === 'studio' ? styles.tabBtnActive : ''
          }`}
          onClick={() => setActiveTab('studio')}
        >
          AI Assistant
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'telemetry'}
          className={`${styles.tabBtn} ${
            activeTab === 'telemetry' ? styles.tabBtnActive : ''
          }`}
          onClick={() => setActiveTab('telemetry')}
        >
          History ({telemetry.length})
        </button>
      </div>

      {activeTab === 'studio' ? (
        <div className={styles.scrollArea}>
          <div className={styles.section}>
            <label htmlFor="inference-mode-select" className={styles.sectionLabel}>
              <span>AI Routing Mode</span>
            </label>
            <select
              id="inference-mode-select"
              className={styles.modeSelect}
              value={routingMode}
              onChange={(e) => setRoutingMode(e.target.value as RoutingPreference)}
            >
              {MODE_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <label className={styles.shieldRow}>
            <div className={styles.shieldRowText}>
              <span>Hide secrets before Cloud</span>
              <span className={styles.shieldRowSub}>
                {piiCount > 0
                  ? `${piiCount} secrets ready to mask locally`
                  : 'Masks emails, keys, phones & money'}
              </span>
            </div>
            <input
              type="checkbox"
              className={styles.switchInput}
              checked={shieldBeforeCloud}
              onChange={(e) => setShieldBeforeCloud(e.target.checked)}
            />
          </label>

          <div className={styles.section}>
            <div className={styles.actionGrid}>
              <button
                type="button"
                className={styles.actionBtn}
                disabled={!note || isRunningAI}
                onClick={() => void onRunAction('summarize')}
              >
                <Sparkles size={13} />
                Summarize
              </button>
              <button
                type="button"
                className={styles.actionBtn}
                disabled={!note || isRunningAI}
                onClick={() => void onRunAction('action-items')}
              >
                <ListChecks size={13} />
                Action Items
              </button>
              <button
                type="button"
                className={`${styles.actionBtn} ${styles.heroBtn}`}
                disabled={!note || isRunningAI || routingMode === 'ONLY_ON_DEVICE'}
                onClick={() => void onRunAction('shield-escalate')}
                title="Requires a mode that permits cloud inference"
              >
                <Shield size={14} />
                Shield Locally → Escalate to Cloud
              </button>
              <button
                type="button"
                className={`${styles.actionBtn} ${styles.crossNoteBtn}`}
                disabled={notesCount === 0 || isRunningAI || routingMode === 'ONLY_ON_DEVICE'}
                onClick={() => void onRunAction('cross-note-synthesis')}
              >
                <Layers size={13} />
                Synthesize All {notesCount} Notes
              </button>
            </div>

            <form className={styles.askForm} onSubmit={handleAskSubmit}>
              <input
                type="text"
                className={styles.askInput}
                placeholder="Ask anything about this note…"
                value={question}
                disabled={!note || isRunningAI}
                onChange={(e) => setQuestion(e.target.value)}
              />
              <button
                type="submit"
                className={styles.askBtn}
                disabled={!note || isRunningAI || !question.trim()}
                aria-label="Ask note"
              >
                <Send size={13} />
              </button>
            </form>
          </div>

          {isRunningAI && (
            <div className={styles.statusBanner}>
              <Loader2 size={14} />
              <span>{activeRunStep || 'Running Firebase AI Logic…'}</span>
            </div>
          )}

          {aiError && <div className={styles.errorBanner}>{aiError}</div>}

          {latestOutput && (
            <div className={styles.resultCard}>
              <div className={styles.resultHeader}>
                <div className={styles.resultTitleRow}>
                  <span className={styles.resultTitle}>{latestOutput.title}</span>
                  <span
                    className={`${styles.sourceBadge} ${
                      latestOutput.source === 'ON_DEVICE'
                        ? styles.sourceOnDevice
                        : styles.sourceInCloud
                    }`}
                  >
                    {latestOutput.source === 'ON_DEVICE' ? 'ON_DEVICE' : 'IN_CLOUD'}
                  </span>
                </div>
                <div className={styles.resultMeta}>
                  <span>{latestOutput.modelName}</span>
                  <span>{latestOutput.latencyMs} ms</span>
                </div>
              </div>

              <div
                className={`${styles.resultBody} markdown-prose`}
                dangerouslySetInnerHTML={{ __html: renderedOutputHtml }}
              />

              {latestOutput.scrubbedPrompt && (
                <div className={styles.payloadBox}>
                  <button
                    type="button"
                    className={styles.payloadToggle}
                    onClick={() => setShowPayload(!showPayload)}
                  >
                    <span>
                      Inspect Cloud Prompt ({latestOutput.matches.length} masked)
                    </span>
                    {showPayload ? (
                      <ChevronUp size={13} />
                    ) : (
                      <ChevronDown size={13} />
                    )}
                  </button>
                  {showPayload && (
                    <>
                      <pre className={styles.payloadPre}>
                        {renderHighlightedPayload(latestOutput.scrubbedPrompt)}
                      </pre>
                      {latestOutput.matches.length > 0 && (
                        <div className={styles.tokenMapList}>
                          {latestOutput.matches.map((m) => (
                            <span key={m.token} className={styles.tokenMapChip}>
                              {m.token} ↔ {m.category}
                            </span>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}

              <div className={styles.resultFooter}>
                <span className={styles.modeHint}>
                  {latestOutput.matches.length > 0
                    ? `${latestOutput.matches.length} secrets restored locally`
                    : latestOutput.actionLabel}
                </span>
                <button
                  type="button"
                  className={styles.appendBtn}
                  onClick={handleAppendToNote}
                  disabled={!note}
                >
                  <ArrowDownToLine size={12} />
                  Save to Note
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className={styles.scrollArea}>
          <div className={styles.kpiGrid}>
            <div className={styles.kpiCard}>
              <span className={styles.kpiValue}>{metrics.onDeviceCount}</span>
              <span className={styles.kpiLabel}>On-Device Runs</span>
            </div>
            <div className={styles.kpiCard}>
              <span className={styles.kpiValue}>{metrics.cloudCount}</span>
              <span className={styles.kpiLabel}>Cloud Runs</span>
            </div>
            <div className={styles.kpiCard}>
              <span className={styles.kpiValue}>{metrics.totalPii}</span>
              <span className={styles.kpiLabel}>Secrets Shielded</span>
            </div>
            <div className={styles.kpiCard}>
              <span className={styles.kpiValue}>
                {metrics.avgLocalMs ? `${metrics.avgLocalMs}ms` : '—'}
              </span>
              <span className={styles.kpiLabel}>Avg Local</span>
            </div>
          </div>

          <div className={styles.sectionLabel}>
            <span>Execution Log</span>
            {telemetry.length > 0 && (
              <button
                type="button"
                className={styles.payloadToggle}
                onClick={clearTelemetry}
              >
                <Trash2 size={12} /> Clear
              </button>
            )}
          </div>

          <div className={styles.ledgerList}>
            {telemetry.length === 0 ? (
              <div className={styles.modeHint}>
                Run any AI action to record live execution proof.
              </div>
            ) : (
              telemetry.map((entry) => (
                <div key={entry.id} className={styles.ledgerItem}>
                  <div className={styles.ledgerTop}>
                    <span className={styles.ledgerAction}>{entry.action}</span>
                    <span
                      className={`${styles.sourceBadge} ${
                        entry.inferenceSource === 'ON_DEVICE'
                          ? styles.sourceOnDevice
                          : styles.sourceInCloud
                      }`}
                    >
                      {entry.inferenceSource}
                    </span>
                  </div>
                  <div className={styles.ledgerSub}>
                    <span>{entry.requestedMode}</span>
                    <span>
                      {entry.latencyMs}ms · {entry.piiRedactedCount} hidden
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </aside>
  );
}
