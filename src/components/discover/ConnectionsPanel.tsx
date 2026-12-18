import React, { useMemo, useState } from 'react';
import { useNoesis } from '../../context/NoesisContext';
import {
  ConnectionCandidate,
  ConnectionRelationshipType,
  DiscoverSourceItem,
} from '../../types';
import { VectorMapResult } from '../../lib/supabase';
import {
  computeConnectionCandidates,
  ConnectionTriageAssessment,
  fragmentToDiscoverItem,
  makePairKey,
  noteToDiscoverItem,
  requestAnalyzeConnection,
  requestTriageConnections,
} from '../../lib/discoverAi';
import {
  GitBranch,
  Sparkles,
  Check,
  X,
  ArrowRight,
  RefreshCw,
  RotateCcw,
  Loader2,
  ExternalLink,
  Layers,
  AlertCircle,
  Filter,
  Eye,
  EyeOff,
} from 'lucide-react';
import { AiProcessBadge } from './AiProcessBadge';

interface ConnectionsPanelProps {
  vectorMap: VectorMapResult | null;
  isLoadingVectors: boolean;
  onRefreshVectors: () => void;
  onSendToSynthesis: (items: DiscoverSourceItem[], topicHint?: string) => void;
}

const RELATIONSHIP_LABELS: Record<
  ConnectionRelationshipType,
  { label: string; badgeClass: string }
> = {
  complementary: {
    label: 'Saling Melengkapi',
    badgeClass:
      'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/20',
  },
  expanding: {
    label: 'Memperluas Topik',
    badgeClass:
      'bg-[#9A3412]/10 dark:bg-[#EA580C]/15 text-[#9A3412] dark:text-[#EA580C] border-[#9A3412]/20 dark:border-[#EA580C]/25',
  },
  contrasting: {
    label: 'Sudut Pandang Berlawanan',
    badgeClass:
      'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/20',
  },
  foundational: {
    label: 'Saling Mendasari',
    badgeClass:
      'bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/20',
  },
  loose: {
    label: 'Bersinggungan Longgar',
    badgeClass:
      'bg-stone-500/10 text-[#6B635B] dark:text-[#A8A196] border-stone-400/30 dark:border-stone-600/40',
  },
};

type ConnectionSensitivity = 'strict' | 'standard' | 'broad';

const CONNECTION_SENSITIVITY_KEY = 'noesis_discover_connection_sensitivity';
const CONNECTION_TRIAGE_STORAGE_KEY = 'noesis_discover_connection_triage_v1';

const CONNECTION_THRESHOLDS: Record<
  ConnectionSensitivity,
  { vector: number; keyword: number; label: string; hint: string }
> = {
  strict: {
    vector: 0.60,
    keyword: 0.34,
    label: 'Ketat',
    hint: '0.60 · Fokus keterkaitan konsep erat',
  },
  standard: {
    vector: 0.52,
    keyword: 0.26,
    label: 'Standar',
    hint: '0.52 · Seimbang ketepatan & variasi',
  },
  broad: {
    vector: 0.45,
    keyword: 0.20,
    label: 'Luas',
    hint: '0.45 · Eksplorasi ide lintas topik',
  },
};

export const ConnectionsPanel: React.FC<ConnectionsPanelProps> = ({
  vectorMap,
  isLoadingVectors,
  onRefreshVectors,
  onSendToSynthesis,
}) => {
  const {
    notes,
    fragments,
    dismissedConnections,
    approvedConnections,
    connectionAnalyses,
    dismissConnection,
    approveConnection,
    saveConnectionAnalysis,
    resetDismissedConnections,
    setActiveNoteId,
    setActiveView,
    openFragmentDrawer,
  } = useNoesis();

  const [viewFilter, setViewFilter] = useState<'pending' | 'approved'>('pending');
  const [sensitivity, setSensitivity] = useState<ConnectionSensitivity>(() => {
    try {
      const saved = localStorage.getItem(CONNECTION_SENSITIVITY_KEY);
      if (saved === 'strict' || saved === 'standard' || saved === 'broad') {
        return saved;
      }
    } catch {
      // Ignore storage read error
    }
    return 'strict';
  });
  const [analyzingPairs, setAnalyzingPairs] = useState<Record<string, boolean>>({});
  const [pairErrors, setPairErrors] = useState<Record<string, string>>({});
  const [isBatchAnalyzing, setIsBatchAnalyzing] = useState(false);
  const [triageResults, setTriageResults] = useState<Record<string, ConnectionTriageAssessment>>(() => {
    try {
      const saved = localStorage.getItem(CONNECTION_TRIAGE_STORAGE_KEY);
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });
  const [isTriaging, setIsTriaging] = useState(false);
  const [triageError, setTriageError] = useState<string | null>(null);
  const [triageNotice, setTriageNotice] = useState<string | null>(null);
  const [showLooseConnections, setShowLooseConnections] = useState(false);

  const handleChangeSensitivity = (next: ConnectionSensitivity) => {
    setSensitivity(next);
    setTriageNotice(null);
    setTriageError(null);
    try {
      localStorage.setItem(CONNECTION_SENSITIVITY_KEY, next);
    } catch {
      // Ignore storage write error
    }
  };

  const dismissedSet = useMemo(() => new Set(dismissedConnections), [dismissedConnections]);
  const approvedSet = useMemo(() => new Set(approvedConnections), [approvedConnections]);
  const activeThresholdConfig = CONNECTION_THRESHOLDS[sensitivity];

  // Candidate pairs waiting for user review
  const pendingCandidates = useMemo<ConnectionCandidate[]>(() => {
    return computeConnectionCandidates(
      notes,
      fragments,
      vectorMap,
      dismissedSet,
      approvedSet,
      {
        minVectorThreshold: activeThresholdConfig.vector,
        minKeywordThreshold: activeThresholdConfig.keyword,
        maxAppearancesPerItem: 2,
        limit: 15,
      }
    );
  }, [notes, fragments, vectorMap, dismissedSet, approvedSet, activeThresholdConfig]);

  // Split strong/unfiltered candidates vs AI-confirmed loose/surface pairs
  const { strongCandidates, looseCandidates } = useMemo(() => {
    const strong: ConnectionCandidate[] = [];
    const loose: ConnectionCandidate[] = [];

    for (const cand of pendingCandidates) {
      const analysis = connectionAnalyses[cand.pairKey];
      const triage = triageResults[cand.pairKey];
      const isLoose = analysis
        ? analysis.relationshipType === 'loose'
        : triage?.verdict === 'loose';

      if (isLoose) {
        loose.push(cand);
      } else {
        strong.push(cand);
      }
    }

    return { strongCandidates: strong, looseCandidates: loose };
  }, [pendingCandidates, connectionAnalyses, triageResults]);

  // Pairs already approved by the user (resolved from current notes & fragments)
  const approvedPairs = useMemo<{ pairKey: string; itemA: DiscoverSourceItem; itemB: DiscoverSourceItem }[]>(() => {
    if (approvedConnections.length === 0) return [];
    const itemMap = new Map<string, DiscoverSourceItem>();
    notes
      .filter((n) => !n.archived)
      .forEach((n) => itemMap.set(n.id, noteToDiscoverItem(n)));
    fragments.forEach((f) => itemMap.set(f.id, fragmentToDiscoverItem(f)));

    const list: { pairKey: string; itemA: DiscoverSourceItem; itemB: DiscoverSourceItem }[] = [];
    for (const key of approvedConnections) {
      const [idA, idB] = key.split('::');
      const itemA = itemMap.get(idA);
      const itemB = itemMap.get(idB);
      if (itemA && itemB) {
        list.push({ pairKey: makePairKey(idA, idB), itemA, itemB });
      }
    }
    return list;
  }, [approvedConnections, notes, fragments]);

  const handleAnalyzePair = async (pairKey: string, itemA: DiscoverSourceItem, itemB: DiscoverSourceItem) => {
    setAnalyzingPairs((prev) => ({ ...prev, [pairKey]: true }));
    setPairErrors((prev) => {
      const next = { ...prev };
      delete next[pairKey];
      return next;
    });

    try {
      const result = await requestAnalyzeConnection(itemA, itemB);
      saveConnectionAnalysis(itemA, itemB, result);
    } catch (err: any) {
      setPairErrors((prev) => ({
        ...prev,
        [pairKey]: err?.message || 'Gagal menganalisis keterkaitan kedua catatan ini.',
      }));
    } finally {
      setAnalyzingPairs((prev) => ({ ...prev, [pairKey]: false }));
    }
  };

  const handleAnalyzeTopThree = async () => {
    const targets = strongCandidates
      .filter((c) => !connectionAnalyses[c.pairKey])
      .slice(0, 3);
    if (targets.length === 0) return;

    setIsBatchAnalyzing(true);
    for (const candidate of targets) {
      await handleAnalyzePair(candidate.pairKey, candidate.itemA, candidate.itemB);
    }
    setIsBatchAnalyzing(false);
  };

  const handleTriageConnections = async () => {
    const targets = strongCandidates.filter(
      (c) => !connectionAnalyses[c.pairKey] && !triageResults[c.pairKey]
    );
    if (targets.length === 0) return;

    setIsTriaging(true);
    setTriageError(null);
    setTriageNotice(null);

    try {
      const { assessments } = await requestTriageConnections(
        targets.map((c) => ({
          pairKey: c.pairKey,
          itemA: c.itemA,
          itemB: c.itemB,
        }))
      );

      let looseFoundCount = 0;
      setTriageResults((prev) => {
        const next = { ...prev };
        for (const item of assessments) {
          next[item.pairKey] = item;
          if (item.verdict === 'loose') looseFoundCount += 1;
        }
        try {
          localStorage.setItem(CONNECTION_TRIAGE_STORAGE_KEY, JSON.stringify(next));
        } catch {
          // Ignore storage write error
        }
        return next;
      });

      if (looseFoundCount > 0) {
        setTriageNotice(
          `${looseFoundCount} koneksi dangkal / permukaan dipisahkan ke lipatan Koneksi Longgar.`
        );
      } else {
        setTriageNotice(
          'Penyaringan selesai: semua pasangan teratas dinilai punya kaitan konsep yang relevan.'
        );
      }
    } catch (err: any) {
      setTriageError(err?.message || 'Gagal menyaring koneksi dengan AI.');
    } finally {
      setIsTriaging(false);
    }
  };

  const handleDismissAllLoose = () => {
    for (const cand of looseCandidates) {
      dismissConnection(cand.itemA, cand.itemB);
    }
    setShowLooseConnections(false);
  };

  const handleOpenSourceItem = (item: DiscoverSourceItem) => {
    if (item.kind === 'note') {
      setActiveNoteId(item.id);
      setActiveView('editor');
    } else {
      openFragmentDrawer(item.id);
    }
  };

  const unanalyzedStrongCount = strongCandidates.filter((c) => !connectionAnalyses[c.pairKey]).length;
  const untriagedStrongCount = strongCandidates.filter(
    (c) => !connectionAnalyses[c.pairKey] && !triageResults[c.pairKey]
  ).length;

  return (
    <div className="space-y-5">
      {/* Control Header Card */}
      <div className="p-4 sm:p-6 rounded-2xl bg-white dark:bg-[#1E1C1A] border border-[#E8E2D8] dark:border-[#2F2B28] shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-serif text-lg sm:text-xl font-medium text-[#221F1D] dark:text-[#EDE8E1]">
              Keterkaitan Tersembunyi Antarcatatan
            </h2>
            <p className="text-xs text-[#6B635B] dark:text-[#A8A196] mt-0.5 leading-relaxed">
              Noesis membandingkan catatan dan fragments yang belum terhubung untuk menjelaskan apakah keduanya saling melengkapi, memperluas gagasan, atau justru bertentangan.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onRefreshVectors}
              disabled={isLoadingVectors}
              className="px-3 py-2 rounded-xl border border-[#E8E2D8] dark:border-[#2F2B28] bg-[#FAF7F2] dark:bg-[#221F1E] text-xs font-medium text-[#6B635B] dark:text-[#A8A196] hover:text-[#221F1D] dark:hover:text-[#EDE8E1] transition-colors flex items-center gap-1.5"
            >
              <RefreshCw size={13} className={isLoadingVectors ? 'animate-spin' : ''} />
              <span>{isLoadingVectors ? 'Memuat...' : 'Segarkan'}</span>
            </button>

            {viewFilter === 'pending' && untriagedStrongCount > 0 && (
              <button
                type="button"
                onClick={handleTriageConnections}
                disabled={isTriaging || isBatchAnalyzing}
                title="Gunakan AI untuk menyaring koneksi yang hanya mirip topik permukaan"
                className="px-3 py-2 rounded-xl border border-[#9A3412]/35 dark:border-[#EA580C]/35 bg-[#FAF7F2] dark:bg-[#221F1E] text-xs font-medium text-[#9A3412] dark:text-[#EA580C] hover:bg-[#9A3412]/10 dark:hover:bg-[#EA580C]/15 disabled:opacity-50 transition-colors flex items-center gap-1.5"
              >
                {isTriaging ? (
                  <Loader2 size={13} className="animate-spin" />
                ) : (
                  <Filter size={13} />
                )}
                <span>{isTriaging ? 'Menyaring...' : `Saring AI (${untriagedStrongCount})`}</span>
              </button>
            )}

            {viewFilter === 'pending' && unanalyzedStrongCount > 0 && (
              <button
                type="button"
                onClick={handleAnalyzeTopThree}
                disabled={isBatchAnalyzing || isTriaging}
                className="px-3.5 py-2 rounded-xl bg-[#9A3412] dark:bg-[#EA580C] text-white text-xs font-medium hover:bg-[#78280E] dark:hover:bg-[#C2410C] disabled:opacity-50 transition-colors flex items-center gap-1.5 shadow-xs"
              >
                {isBatchAnalyzing ? (
                  <Loader2 size={13} className="animate-spin" />
                ) : (
                  <Sparkles size={13} />
                )}
                <span>
                  {isBatchAnalyzing
                    ? 'Menganalisis...'
                    : `Jelaskan ${Math.min(3, unanalyzedStrongCount)} Teratas`}
                </span>
              </button>
            )}
          </div>
        </div>

        {/* Sub-filter: Pending Review vs Approved + Ketajaman + Restore Dismissed */}
        <div className="flex flex-col gap-2.5 pt-2 border-t border-[#E8E2D8] dark:border-[#2F2B28]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center p-1 bg-[#F5EFEB] dark:bg-[#151413] rounded-xl border border-[#E8E2D8] dark:border-[#2F2B28]">
              <button
                type="button"
                onClick={() => setViewFilter('pending')}
                className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors ${
                  viewFilter === 'pending'
                    ? 'bg-white dark:bg-[#272422] text-[#9A3412] dark:text-[#EA580C] shadow-2xs'
                    : 'text-[#6B635B] dark:text-[#A8A196]'
                }`}
              >
                Perlu Tinjauan ({strongCandidates.length})
              </button>
              <button
                type="button"
                onClick={() => setViewFilter('approved')}
                className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors ${
                  viewFilter === 'approved'
                    ? 'bg-white dark:bg-[#272422] text-[#9A3412] dark:text-[#EA580C] shadow-2xs'
                    : 'text-[#6B635B] dark:text-[#A8A196]'
                }`}
              >
                Disetujui ({approvedPairs.length})
              </button>
            </div>

            {dismissedConnections.length > 0 && (
              <button
                type="button"
                onClick={resetDismissedConnections}
                className="text-xs text-[#6B635B] dark:text-[#A8A196] hover:text-[#9A3412] dark:hover:text-[#EA580C] flex items-center gap-1.5 transition-colors"
              >
                <RotateCcw size={12} />
                <span>Pulihkan {dismissedConnections.length} yang ditolak</span>
              </button>
            )}
          </div>

          {viewFilter === 'pending' && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#E8E2D8]/70 dark:border-[#2F2B28]/70">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-[#6B635B] dark:text-[#A8A196]">
                  Ketajaman:
                </span>
                <div className="flex items-center p-1 bg-[#F5EFEB] dark:bg-[#151413] rounded-xl border border-[#E8E2D8] dark:border-[#2F2B28]">
                  {(['strict', 'standard', 'broad'] as const).map((level) => (
                    <button
                      key={level}
                      type="button"
                      onClick={() => handleChangeSensitivity(level)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${
                        sensitivity === level
                          ? 'bg-white dark:bg-[#272422] text-[#9A3412] dark:text-[#EA580C] shadow-2xs'
                          : 'text-[#6B635B] dark:text-[#A8A196]'
                      }`}
                    >
                      {CONNECTION_THRESHOLDS[level].label}
                    </button>
                  ))}
                </div>
              </div>

              <span className="text-[11px] font-mono text-[#9C9388] dark:text-[#736C62]">
                {activeThresholdConfig.hint}
              </span>
            </div>
          )}
          {viewFilter === 'pending' && triageError && (
            <div className="p-2.5 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <AlertCircle size={14} className="shrink-0" />
                <span>{triageError}</span>
              </div>
              <button
                type="button"
                onClick={() => setTriageError(null)}
                aria-label="Tutup pesan error"
                className="p-1 text-red-600 dark:text-red-300 hover:opacity-75 shrink-0"
              >
                <X size={13} />
              </button>
            </div>
          )}

          {viewFilter === 'pending' && triageNotice && (
            <div className="p-2.5 rounded-xl bg-[#FAF7F2] dark:bg-[#221F1E] border border-[#E8E2D8] dark:border-[#2F2B28] text-xs text-[#6B635B] dark:text-[#A8A196] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Filter size={13} className="text-[#9A3412] dark:text-[#EA580C] shrink-0" />
                <span>{triageNotice}</span>
              </div>
              <button
                type="button"
                onClick={() => setTriageNotice(null)}
                aria-label="Tutup notifikasi penyaringan"
                className="p-1 text-[#9C9388] hover:text-[#221F1D] dark:hover:text-[#EDE8E1] shrink-0"
              >
                <X size={13} />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Loading Indicator on initial vector load */}
      {isLoadingVectors && pendingCandidates.length === 0 ? (
        <div className="p-10 rounded-2xl bg-white dark:bg-[#1E1C1A] border border-[#E8E2D8] dark:border-[#2F2B28] text-center space-y-2">
          <Loader2 size={22} className="animate-spin text-[#9A3412] dark:text-[#EA580C] mx-auto" />
          <p className="text-xs text-[#6B635B] dark:text-[#A8A196]">
            Memetakan keterkaitan antar catatan dan fragments...
          </p>
        </div>
      ) : viewFilter === 'pending' ? (
        (() => {
          const renderCandidateCard = (candidate: ConnectionCandidate) => {
            const analysis = connectionAnalyses[candidate.pairKey];
            const triage = triageResults[candidate.pairKey];
            const isAnalyzing = Boolean(analyzingPairs[candidate.pairKey]);
            const errorMsg = pairErrors[candidate.pairKey];
            const relStyle = analysis
              ? RELATIONSHIP_LABELS[analysis.relationshipType] || RELATIONSHIP_LABELS.complementary
              : null;

            return (
              <div
                key={candidate.pairKey}
                className="p-4 sm:p-6 rounded-2xl bg-white dark:bg-[#1E1C1A] border border-[#E8E2D8] dark:border-[#2F2B28] shadow-xs space-y-4"
              >
                {/* Top Meta Row — Qualitative basis without raw % focus */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-mono text-[#6B635B] dark:text-[#A8A196] bg-[#FAF7F2] dark:bg-[#272422] px-2.5 py-1 rounded-lg border border-[#E8E2D8] dark:border-[#2F2B28]">
                      <Layers size={11} className="text-[#9A3412] dark:text-[#EA580C]" />
                      <span>
                        {candidate.basis === 'vector'
                          ? 'Potensi Keterkaitan Makna'
                          : 'Kemiripan Konsep & Tag'}
                      </span>
                    </span>

                    {relStyle ? (
                      <span
                        className={`text-[11px] font-medium px-2.5 py-1 rounded-lg border ${relStyle.badgeClass}`}
                      >
                        {relStyle.label}
                      </span>
                    ) : triage ? (
                      <span
                        className={`text-[11px] font-medium px-2.5 py-1 rounded-lg border ${
                          triage.verdict === 'loose'
                            ? RELATIONSHIP_LABELS.loose.badgeClass
                            : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/20'
                        }`}
                      >
                        {triage.verdict === 'loose' ? 'Bersinggungan Longgar' : 'Konsep Terkait'}
                      </span>
                    ) : null}
                  </div>

                  {!analysis && (
                    <button
                      type="button"
                      onClick={() =>
                        handleAnalyzePair(candidate.pairKey, candidate.itemA, candidate.itemB)
                      }
                      disabled={isAnalyzing}
                      className="px-3 py-1.5 rounded-xl bg-[#FAF7F2] dark:bg-[#272422] border border-[#E8E2D8] dark:border-[#2F2B28] text-xs font-medium text-[#9A3412] dark:text-[#EA580C] hover:border-[#9A3412] dark:hover:border-[#EA580C] disabled:opacity-50 transition-colors flex items-center gap-1.5"
                    >
                      {isAnalyzing ? (
                        <Loader2 size={13} className="animate-spin" />
                      ) : (
                        <Sparkles size={13} />
                      )}
                      <span>{isAnalyzing ? 'Menganalisis...' : 'Jelaskan Keterkaitan'}</span>
                    </button>
                  )}
                </div>

                {/* Two Source Cards Side-by-Side */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {[candidate.itemA, candidate.itemB].map((item) => (
                    <div
                      key={item.id}
                      className="p-3.5 rounded-xl bg-[#FAF7F2] dark:bg-[#151413] border border-[#E8E2D8] dark:border-[#2F2B28] flex flex-col justify-between gap-2"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] font-mono uppercase font-semibold text-[#9A3412] dark:text-[#EA580C]">
                            {item.kind === 'fragment' ? 'Fragment' : 'Catatan'} · {item.type}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleOpenSourceItem(item)}
                            title="Buka sumber asli"
                            className="text-[11px] text-[#9C9388] hover:text-[#9A3412] dark:hover:text-[#EA580C] flex items-center gap-1 transition-colors"
                          >
                            <span>Buka</span>
                            <ExternalLink size={11} />
                          </button>
                        </div>
                        <h3 className="font-serif text-base font-medium text-[#221F1D] dark:text-[#EDE8E1] mt-1 line-clamp-1">
                          {item.title}
                        </h3>
                        <p className="text-xs text-[#6B635B] dark:text-[#A8A196] mt-1 line-clamp-3 leading-relaxed">
                          {item.excerpt || 'Tanpa pratinjau isi'}
                        </p>
                      </div>

                      {item.tags.length > 0 && (
                        <div className="flex flex-wrap gap-1 pt-1">
                          {item.tags.slice(0, 4).map((t) => (
                            <span
                              key={t}
                              className="text-[10px] font-mono text-[#9C9388] dark:text-[#736C62]"
                            >
                              #{t}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                {/* Pair Error Notice */}
                {errorMsg && (
                  <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 text-xs text-red-700 dark:text-red-300 flex items-center gap-2">
                    <AlertCircle size={14} className="shrink-0" />
                    <span>{errorMsg}</span>
                  </div>
                )}

                {/* Quick Triage Reason (when not yet deeply analyzed) */}
                {!analysis && triage?.reason && (
                  <div className="px-3.5 py-2.5 rounded-xl bg-[#FAF7F2] dark:bg-[#221F1D] border border-[#E8E2D8] dark:border-[#2F2B28] flex items-start gap-2 text-xs text-[#6B635B] dark:text-[#A8A196]">
                    <Filter size={13} className="text-[#9A3412] dark:text-[#EA580C] shrink-0 mt-0.5" />
                    <span>{triage.reason}</span>
                  </div>
                )}

                {/* Qualitative Connection Explanation (when analyzed) */}
                {analysis && (
                  <div className="p-4 rounded-xl bg-[#F5EFEB] dark:bg-[#221F1D] border border-[#E8E2D8] dark:border-[#2F2B28] space-y-2.5">
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-mono uppercase tracking-wider text-[#9A3412] dark:text-[#EA580C] font-semibold">
                          Kesamaan Inti
                        </span>
                        <AiProcessBadge
                          featureName="Analisis Keterkaitan (Connections)"
                          modelUsed={analysis.modelUsed}
                          fallbackUsed={analysis.fallbackUsed}
                          aiTrace={analysis.aiTrace}
                          overlayKey={`ai-trace-conn-pending-${candidate.pairKey}`}
                        />
                      </div>
                      <p className="text-xs sm:text-sm text-[#221F1D] dark:text-[#EDE8E1] mt-0.5 leading-relaxed">
                        {analysis.similaritySummary}
                      </p>
                    </div>
                    <div>
                      <span className="text-[10px] font-mono uppercase tracking-wider text-[#9C9388] font-semibold">
                        Hubungan yang Terbentuk
                      </span>
                      <p className="text-xs sm:text-sm text-[#6B635B] dark:text-[#A8A196] mt-0.5 leading-relaxed">
                        {analysis.connectionInsight}
                      </p>
                    </div>
                    <div>
                      <span className="text-[10px] font-mono uppercase tracking-wider text-[#9C9388] font-semibold">
                        Potensi Penggabungan
                      </span>
                      <p className="text-xs text-[#6B635B] dark:text-[#A8A196] italic mt-0.5 leading-relaxed">
                        “{analysis.synthesisPotential}”
                      </p>
                    </div>
                  </div>
                )}

                {/* Approve / Reject / Synthesize Action Bar */}
                <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-[#E8E2D8] dark:border-[#2F2B28]">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => approveConnection(candidate.itemA, candidate.itemB)}
                      className="px-3.5 py-2 rounded-xl bg-[#9A3412] dark:bg-[#EA580C] text-white text-xs font-medium hover:bg-[#78280E] dark:hover:bg-[#C2410C] transition-colors flex items-center gap-1.5 shadow-2xs"
                    >
                      <Check size={13} />
                      <span>Setujui Hubungan</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => dismissConnection(candidate.itemA, candidate.itemB)}
                      className="px-3.5 py-2 rounded-xl border border-[#E8E2D8] dark:border-[#2F2B28] text-xs font-medium text-[#6B635B] dark:text-[#A8A196] hover:text-red-600 hover:border-red-300 dark:hover:border-red-900/50 transition-colors flex items-center gap-1.5"
                    >
                      <X size={13} />
                      <span>Tolak</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      onSendToSynthesis(
                        [candidate.itemA, candidate.itemB],
                        analysis?.synthesisPotential
                      )
                    }
                    className="px-3.5 py-2 rounded-xl border border-[#E8E2D8] dark:border-[#2F2B28] bg-[#FAF7F2] dark:bg-[#272422] text-xs font-medium text-[#221F1D] dark:text-[#EDE8E1] hover:border-[#9A3412] hover:text-[#9A3412] dark:hover:text-[#EA580C] transition-colors flex items-center gap-1.5"
                  >
                    <Sparkles size={13} />
                    <span>Bawa ke Synthesis</span>
                    <ArrowRight size={12} />
                  </button>
                </div>
              </div>
            );
          };

          if (pendingCandidates.length === 0) {
            return (
              <div className="p-8 sm:p-10 rounded-2xl bg-[#F5EFEB]/70 dark:bg-[#1E1C1A]/60 border border-dashed border-[#D6CEBE] dark:border-[#332F2C] text-center space-y-3">
                <div className="w-10 h-10 rounded-xl bg-[#9A3412]/10 dark:bg-[#EA580C]/20 text-[#9A3412] dark:text-[#EA580C] flex items-center justify-center mx-auto">
                  <GitBranch size={18} />
                </div>
                <h3 className="font-serif text-lg font-medium text-[#221F1D] dark:text-[#EDE8E1]">
                  {sensitivity === 'broad'
                    ? 'Belum Ada Pasangan Baru yang Menunggu Tinjauan'
                    : `Belum Ada Pasangan Kuat di Mode ${activeThresholdConfig.label}`}
                </h3>
                <p className="text-xs text-[#6B635B] dark:text-[#A8A196] max-w-md mx-auto leading-relaxed">
                  {sensitivity === 'broad'
                    ? 'Tambahkan lebih banyak catatan atau fragments, atau pastikan catatanmu sudah di-embed di Settings agar Noesis dapat membaca hubungan maknanya secara lebih dalam.'
                    : 'Belum ada pasangan catatan yang cukup dekat pada batas ketajaman ini. Kamu bisa mencoba melonggarkan ketajaman untuk eksplorasi lebih luas.'}
                </p>
                {sensitivity !== 'broad' && (
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                    {sensitivity === 'strict' && (
                      <button
                        type="button"
                        onClick={() => handleChangeSensitivity('standard')}
                        className="px-3.5 py-2 rounded-xl bg-[#9A3412] dark:bg-[#EA580C] text-white text-xs font-medium hover:bg-[#78280E] dark:hover:bg-[#C2410C] transition-colors"
                      >
                        Coba Mode Standar
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleChangeSensitivity('broad')}
                      className="px-3.5 py-2 rounded-xl border border-[#E8E2D8] dark:border-[#2F2B28] bg-white dark:bg-[#272422] text-xs font-medium text-[#221F1D] dark:text-[#EDE8E1] hover:border-[#9A3412] dark:hover:border-[#EA580C] transition-colors"
                    >
                      Coba Mode Luas
                    </button>
                  </div>
                )}
              </div>
            );
          }

          return (
            <div className="space-y-4">
              {strongCandidates.length === 0 ? (
                <div className="p-6 sm:p-8 rounded-2xl bg-[#F5EFEB]/70 dark:bg-[#1E1C1A]/60 border border-dashed border-[#D6CEBE] dark:border-[#332F2C] text-center space-y-2.5">
                  <h3 className="font-serif text-base sm:text-lg font-medium text-[#221F1D] dark:text-[#EDE8E1]">
                    Semua {looseCandidates.length} Kandidat Dinilai Bersinggungan Longgar
                  </h3>
                  <p className="text-xs text-[#6B635B] dark:text-[#A8A196] max-w-md mx-auto leading-relaxed">
                    AI menilai pasangan pada level ini hanya bersinggungan secara permukaan. Kamu bisa meninjau lipatan di bawah, menolaknya sekaligus, atau melonggarkan ketajaman.
                  </p>
                </div>
              ) : (
                strongCandidates.map(renderCandidateCard)
              )}

              {/* Collapsible Loose / Surface-Level Connections Section */}
              {looseCandidates.length > 0 && (
                <div className="pt-2 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-[#F5EFEB]/80 dark:bg-[#1E1C1A] border border-[#E8E2D8] dark:border-[#2F2B28]">
                    <button
                      type="button"
                      onClick={() => setShowLooseConnections((prev) => !prev)}
                      className="text-xs font-medium text-[#6B635B] dark:text-[#A8A196] hover:text-[#221F1D] dark:hover:text-[#EDE8E1] flex items-center gap-1.5 transition-colors"
                    >
                      {showLooseConnections ? <EyeOff size={14} /> : <Eye size={14} />}
                      <span>
                        {showLooseConnections
                          ? `Sembunyikan ${looseCandidates.length} koneksi longgar`
                          : `Tampilkan ${looseCandidates.length} koneksi longgar (disaring AI)`}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={handleDismissAllLoose}
                      className="text-xs font-medium text-red-600 dark:text-red-400 hover:underline flex items-center gap-1"
                    >
                      <X size={13} />
                      <span>Tolak Semua Longgar</span>
                    </button>
                  </div>

                  {showLooseConnections && (
                    <div className="space-y-4 opacity-90">
                      {looseCandidates.map(renderCandidateCard)}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })()
      ) : /* APPROVED CONNECTIONS LIST */
      approvedPairs.length === 0 ? (
        <div className="p-8 sm:p-10 rounded-2xl bg-[#F5EFEB]/70 dark:bg-[#1E1C1A]/60 border border-dashed border-[#D6CEBE] dark:border-[#332F2C] text-center space-y-2">
          <p className="text-sm font-serif text-[#221F1D] dark:text-[#EDE8E1]">
            Belum ada koneksi yang disetujui.
          </p>
          <p className="text-xs text-[#6B635B] dark:text-[#A8A196]">
            Saat kamu menyetujui hubungan pada tab “Perlu Tinjauan”, pasangan catatan akan tertaut dan tersimpan di sini.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {approvedPairs.map((pair) => {
            const analysis = connectionAnalyses[pair.pairKey];
            const relStyle = analysis
              ? RELATIONSHIP_LABELS[analysis.relationshipType] || RELATIONSHIP_LABELS.complementary
              : null;

            return (
              <div
                key={pair.pairKey}
                className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-[#1E1C1A] border border-[#E8E2D8] dark:border-[#2F2B28] shadow-xs space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2.5 py-0.5 rounded-lg bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20">
                      <Check size={11} />
                      <span>Terhubung</span>
                    </span>
                    {relStyle && (
                      <span
                        className={`text-[11px] font-medium px-2.5 py-0.5 rounded-lg border ${relStyle.badgeClass}`}
                      >
                        {relStyle.label}
                      </span>
                    )}
                    {analysis && (
                      <AiProcessBadge
                        featureName="Analisis Keterkaitan (Connections)"
                        modelUsed={analysis.modelUsed}
                        fallbackUsed={analysis.fallbackUsed}
                        aiTrace={analysis.aiTrace}
                        overlayKey={`ai-trace-conn-approved-${pair.pairKey}`}
                      />
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      onSendToSynthesis([pair.itemA, pair.itemB], analysis?.synthesisPotential)
                    }
                    className="px-3 py-1.5 rounded-xl bg-[#FAF7F2] dark:bg-[#272422] border border-[#E8E2D8] dark:border-[#2F2B28] text-xs font-medium text-[#9A3412] dark:text-[#EA580C] hover:border-[#9A3412] transition-colors flex items-center gap-1.5"
                  >
                    <Sparkles size={12} />
                    <span>Gabungkan di Synthesis</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {[pair.itemA, pair.itemB].map((item) => (
                    <div
                      key={item.id}
                      onClick={() => handleOpenSourceItem(item)}
                      className="p-3 rounded-xl bg-[#FAF7F2] dark:bg-[#151413] border border-[#E8E2D8] dark:border-[#2F2B28] cursor-pointer hover:border-[#9A3412] transition-colors"
                    >
                      <span className="text-[10px] font-mono uppercase text-[#9A3412] dark:text-[#EA580C]">
                        {item.kind === 'fragment' ? 'Fragment' : 'Catatan'}
                      </span>
                      <div className="font-serif text-sm font-medium text-[#221F1D] dark:text-[#EDE8E1] line-clamp-1 mt-0.5">
                        {item.title}
                      </div>
                    </div>
                  ))}
                </div>

                {analysis && (
                  <p className="text-xs text-[#6B635B] dark:text-[#A8A196] leading-relaxed">
                    {analysis.connectionInsight}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
