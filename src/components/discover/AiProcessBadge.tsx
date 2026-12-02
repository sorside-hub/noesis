import React, { useState, useId } from 'react';
import {
  Info,
  AlertCircle,
  X,
  CheckCircle2,
  XCircle,
  Clock,
  Cpu,
} from 'lucide-react';
import { AiExecutionTrace, AiProviderId } from '../../types';
import { getProviderLabel } from '../../../shared/aiProviders';
import { useBackOverlay } from '../../hooks/useBackOverlay';

interface AiProcessBadgeProps {
  featureName: string;
  providerUsed?: AiProviderId;
  modelUsed?: string;
  fallbackUsed?: boolean;
  aiTrace?: AiExecutionTrace;
  overlayKey?: string;
}

const formatDuration = (ms?: number): string => {
  if (typeof ms !== 'number' || Number.isNaN(ms) || ms < 0) return '';
  if (ms < 1000) return `${ms} ms`;
  return `${(ms / 1000).toFixed(1)} dtk`;
};

const formatProviderModel = (provider?: AiProviderId, model?: string): string => {
  if (!model) return '';
  if (!provider) return model;
  return `${getProviderLabel(provider)} · ${model}`;
};

export const AiProcessBadge: React.FC<AiProcessBadgeProps> = ({
  featureName,
  providerUsed,
  modelUsed,
  fallbackUsed,
  aiTrace,
  overlayKey,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const autoId = useId();
  useBackOverlay(isOpen, () => setIsOpen(false), overlayKey || `ai-process-${autoId}`);

  const resolvedProvider = aiTrace?.providerUsed || providerUsed;
  const resolvedModel = aiTrace?.modelUsed || modelUsed;
  const resolvedDisplay = formatProviderModel(resolvedProvider, resolvedModel);
  const primaryDisplay = formatProviderModel(aiTrace?.primaryProvider, aiTrace?.primaryModel);
  const isFallback = Boolean(aiTrace?.fallbackUsed ?? fallbackUsed);
  const isRetriedPrimary = Boolean(aiTrace?.retriedPrimary && !isFallback);

  if (!resolvedModel && !aiTrace) return null;

  const badgeButtonClasses = isFallback
    ? 'text-amber-700 dark:text-amber-300 bg-amber-500/12 border-amber-500/35 hover:bg-amber-500/20'
    : isRetriedPrimary
    ? 'text-[#9A3412] dark:text-[#EA580C] bg-[#9A3412]/10 dark:bg-[#EA580C]/15 border-[#9A3412]/25 dark:border-[#EA580C]/30 hover:bg-[#9A3412]/15'
    : 'text-[#6B635B] dark:text-[#A8A196] bg-[#FAF7F2] dark:bg-[#272422] border-[#E8E2D8] dark:border-[#2F2B28] hover:text-[#221F1D] dark:hover:text-[#EDE8E1] hover:border-[#D6CEBE] dark:hover:border-[#443E3A]';

  const triggerLabel = isFallback
    ? `Model Fallback (${resolvedDisplay}) — Klik untuk lihat log proses AI`
    : isRetriedPrimary
    ? `Model Utama setelah retry (${resolvedDisplay}) — Klik untuk lihat log proses AI`
    : `Model Utama (${resolvedDisplay}) — Klik untuk lihat info proses AI`;

  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setIsOpen(true);
        }}
        title={triggerLabel}
        aria-label={triggerLabel}
        className={`inline-flex items-center gap-1 px-1.5 py-1 rounded-lg border text-[10px] font-mono tabular-nums transition-colors shrink-0 cursor-pointer ${badgeButtonClasses}`}
      >
        {isFallback ? <AlertCircle size={12} /> : <Info size={12} />}
        {isFallback && <span className="font-medium leading-none">Fallback</span>}
      </button>

      {isOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-[2px] animate-in fade-in duration-150"
          onClick={() => setIsOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Log Proses AI — ${featureName}`}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-[var(--surface-bg)] border border-[var(--border-subtle)] shadow-2xl overflow-hidden"
          >
            {/* Header */}
            <div className="px-4 py-3.5 border-b border-[var(--border-subtle)] bg-[var(--canvas-bg)] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <div
                  className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                    isFallback
                      ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                      : 'bg-[var(--accent-terracotta)]/10 text-[var(--accent-terracotta)]'
                  }`}
                >
                  {isFallback ? <AlertCircle size={15} /> : <Cpu size={15} />}
                </div>
                <div className="min-w-0">
                  <h3 className="font-serif text-sm font-semibold text-[var(--text-primary)] truncate">
                    Info Model &amp; Proses AI
                  </h3>
                  <p className="text-[11px] font-mono text-[var(--text-tertiary)] truncate">
                    {featureName}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="Tutup popup"
                className="p-1 rounded-lg text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] transition-colors"
              >
                <X size={16} />
              </button>
            </div>

            {/* Body */}
            <div className="p-4 space-y-4 max-h-[75vh] overflow-y-auto">
              {/* Summary Status Box */}
              <div className="p-3.5 rounded-xl bg-[var(--canvas-bg)] border border-[var(--border-subtle)] space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span
                    className={`inline-flex items-center gap-1.5 text-[11px] font-medium px-2.5 py-0.5 rounded-lg border ${
                      isFallback
                        ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/25'
                        : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/20'
                    }`}
                  >
                    {isFallback ? <AlertCircle size={11} /> : <CheckCircle2 size={11} />}
                    <span>{isFallback ? 'Diproses oleh Model Fallback' : 'Diproses oleh Model Utama'}</span>
                  </span>

                  {aiTrace?.totalDurationMs !== undefined && (
                    <span className="text-[11px] font-mono tabular-nums text-[var(--text-tertiary)]">
                      Total: {formatDuration(aiTrace.totalDurationMs)}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[var(--text-secondary)] shrink-0">Model aktif</span>
                    <code className="font-mono text-[11px] px-2 py-0.5 rounded bg-[var(--surface-bg)] border border-[var(--border-subtle)] text-[var(--text-primary)] truncate max-w-[260px]">
                      {resolvedDisplay}
                    </code>
                  </div>
                  {primaryDisplay && isFallback && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[var(--text-secondary)] shrink-0">Model utama</span>
                      <code className="font-mono text-[11px] text-[var(--text-tertiary)] truncate max-w-[260px]">
                        {primaryDisplay}
                      </code>
                    </div>
                  )}
                </div>
              </div>

              {/* Fallback Warning Note */}
              {isFallback && (
                <div className="p-3 rounded-xl bg-amber-50/80 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-900/50 text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
                  Model utama gagal setelah mencoba ulang, sehingga sistem otomatis memakai model cadangan. Jika hasil terasa kurang mendalam, kamu bisa mengulangi proses untuk mencoba kembali dengan model utama.
                </div>
              )}

              {/* Step-by-Step Timeline */}
              {aiTrace?.steps && aiTrace.steps.length > 0 ? (
                <div className="space-y-2">
                  <span className="block text-[10px] font-mono uppercase tracking-wider text-[var(--text-tertiary)]">
                    Urutan Proses ({aiTrace.steps.length} langkah)
                  </span>
                  <div className="space-y-2">
                    {aiTrace.steps.map((s) => {
                      const StepIcon =
                        s.status === 'success'
                          ? CheckCircle2
                          : s.status === 'failed'
                          ? XCircle
                          : Clock;
                      const iconColor =
                        s.status === 'success'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : s.status === 'failed'
                          ? 'text-red-600 dark:text-red-400'
                          : 'text-amber-600 dark:text-amber-400';

                      const stepModelLabel = formatProviderModel(s.provider, s.model);

                      return (
                        <div
                          key={s.step}
                          className="p-2.5 rounded-xl bg-[var(--canvas-bg)] border border-[var(--border-subtle)] flex items-start gap-2.5"
                        >
                          <StepIcon size={14} className={`${iconColor} shrink-0 mt-0.5`} />
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-medium text-[var(--text-primary)]">
                                {s.label}
                              </span>
                              {s.durationMs !== undefined && (
                                <span className="text-[10px] font-mono tabular-nums text-[var(--text-tertiary)] shrink-0">
                                  {formatDuration(s.durationMs)}
                                </span>
                              )}
                            </div>
                            {stepModelLabel && (
                              <div className="text-[10px] font-mono text-[var(--text-secondary)] truncate">
                                Model: {stepModelLabel}
                              </div>
                            )}
                            {s.detail && (
                              <p className="text-[11px] text-[var(--text-secondary)] leading-snug break-words">
                                {s.detail}
                              </p>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <p className="text-[11px] text-[#9C9388] dark:text-[#736C62] leading-relaxed">
                  Riwayat langkah terperinci belum tersedia untuk hasil analisis lama yang tersimpan sebelumnya. Jalankan ulang analisis untuk merekam log percobaan &amp; fallback lengkap.
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
