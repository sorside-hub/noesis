import React, { useState, useEffect } from 'react';
import { useNoesis } from '../context/NoesisContext';
import { useBackOverlay } from '../hooks/useBackOverlay';
import { useScrollRestoration } from '../hooks/useScrollRestoration';
import {
  Download,
  RotateCcw,
  Check,
  Database,
  Copy,
  Code2,
  ChevronDown,
  ChevronUp,
  Sparkles,
  Shield,
  LogOut,
  LogIn,
  KeyRound,
  Loader2,
  Trash2,
  Cpu,
  RefreshCw,
  AlertTriangle,
  X,
} from 'lucide-react';
import { SUPABASE_SQL_SCRIPT } from '../data/supabaseSchema';
import {
  AI_PROVIDER_CATALOG,
  AI_PROVIDER_ORDER,
  getProviderLabel,
  type AiProviderId,
} from '../../shared/aiProviders';
import { routingFromHealthStatus } from '../lib/aiRoutingStorage';

export const SettingsPage: React.FC = () => {
  const scrollRef = useScrollRestoration<HTMLDivElement>('settings');
  const {
    notes,
    relics,
    projects,
    authUser,
    exitOfflineMode,
    requestSignOut,
    requestWipeLocalExit,
    requestResetWorkspace,
    updatePassword,
    isSupabaseConnected,
    syncAllToSupabase,
    aiHealth,
    aiHealthLoading,
    refreshAiHealth,
    aiRouting,
    setAiRouting,
    resetAiRoutingToDefaults,
    isSemanticSearch,
    setIsSemanticSearch,
    semanticSensitivity,
    setSemanticSensitivity,
  } = useNoesis();
  const [customPrimaryMode, setCustomPrimaryMode] = useState<boolean>(() => {
    const def = AI_PROVIDER_CATALOG[aiRouting.primary.provider];
    return !def.presets.some((p) => p.id === aiRouting.primary.model);
  });
  const [customFallbackMode, setCustomFallbackMode] = useState<boolean>(() => {
    const def = AI_PROVIDER_CATALOG[aiRouting.fallback.provider];
    return !def.presets.some((p) => p.id === aiRouting.fallback.model);
  });
  const [primaryModelDraft, setPrimaryModelDraft] = useState<string>(aiRouting.primary.model);
  const [fallbackModelDraft, setFallbackModelDraft] = useState<string>(aiRouting.fallback.model);

  useEffect(() => {
    setPrimaryModelDraft(aiRouting.primary.model);
  }, [aiRouting.primary.model]);

  useEffect(() => {
    setFallbackModelDraft(aiRouting.fallback.model);
  }, [aiRouting.fallback.model]);
  const [copiedExport, setCopiedExport] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);
  const [isSyncingAll, setIsSyncingAll] = useState(false);
  const [syncResult, setSyncResult] = useState<string | null>(null);

  // Account & Password Change State
  const [showPasswordForm, setShowPasswordForm] = useState(false);
  const [newPasswordInput, setNewPasswordInput] = useState('');
  const [confirmPasswordInput, setConfirmPasswordInput] = useState('');
  const [isUpdatingPassword, setIsUpdatingPassword] = useState(false);
  const [passwordNotice, setPasswordNotice] = useState<{ ok: boolean; msg: string } | null>(null);

  // Supabase SQL Preview State
  const [showSqlPreview, setShowSqlPreview] = useState(false);

  useBackOverlay(showPasswordForm, () => setShowPasswordForm(false), 'settings-password-form');
  useBackOverlay(showSqlPreview, () => setShowSqlPreview(false), 'settings-sql-preview');

  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordNotice(null);
    if (newPasswordInput.length < 6) {
      setPasswordNotice({ ok: false, msg: 'Password baru minimal 6 karakter.' });
      return;
    }
    if (newPasswordInput !== confirmPasswordInput) {
      setPasswordNotice({ ok: false, msg: 'Konfirmasi password tidak cocok.' });
      return;
    }
    setIsUpdatingPassword(true);
    const res = await updatePassword(newPasswordInput);
    setIsUpdatingPassword(false);
    if (res.ok) {
      setPasswordNotice({ ok: true, msg: 'Password berhasil diperbarui!' });
      setNewPasswordInput('');
      setConfirmPasswordInput('');
      setTimeout(() => {
        setShowPasswordForm(false);
        setPasswordNotice(null);
      }, 2200);
    } else {
      setPasswordNotice({ ok: false, msg: res.error || 'Gagal memperbarui password.' });
    }
  };

  const handleCopySQL = () => {
    navigator.clipboard?.writeText(SUPABASE_SQL_SCRIPT);
    setCopiedSql(true);
    setTimeout(() => setCopiedSql(false), 2200);
  };

  const handleSyncAll = async () => {
    setIsSyncingAll(true);
    setSyncResult(null);
    const res = await syncAllToSupabase();
    setIsSyncingAll(false);
    if (res.success) {
      setSyncResult(
        `Tersinkron ${res.notesCount} catatan, ${res.fragmentsCount} fragments${
          typeof res.projectsCount === 'number' ? `, & ${res.projectsCount} projects` : ''
        } ke Supabase!`
      );
      setTimeout(() => setSyncResult(null), 4000);
    } else {
      setSyncResult('Supabase belum terhubung. Periksa kredensial URL & Key Anda.');
      setTimeout(() => setSyncResult(null), 5000);
    }
  };

  const handleExportJSON = () => {
    const data = {
      app: 'Noesis',
      exportDate: new Date().toISOString(),
      notes,
      fragments: relics,
      projects,
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `noesis-archive-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setCopiedExport(true);
    setTimeout(() => setCopiedExport(false), 2500);
  };

  const handleResetData = () => {
    requestResetWorkspace();
  };

  const primaryProviderDef = AI_PROVIDER_CATALOG[aiRouting.primary.provider];
  const fallbackProviderDef = AI_PROVIDER_CATALOG[aiRouting.fallback.provider];
  const primaryPresetMatch = primaryProviderDef.presets.find((p) => p.id === aiRouting.primary.model);
  const fallbackPresetMatch = fallbackProviderDef.presets.find((p) => p.id === aiRouting.fallback.model);
  const primaryConfigured = aiHealth ? aiHealth.providersConfigured[aiRouting.primary.provider] : true;
  const fallbackConfigured = aiHealth ? aiHealth.providersConfigured[aiRouting.fallback.provider] : true;
  const serverDefaults = routingFromHealthStatus(aiHealth);
  const isCustomRoutingActive =
    aiRouting.primary.provider !== serverDefaults.primary.provider ||
    aiRouting.primary.model !== serverDefaults.primary.model ||
    aiRouting.fallback.enabled !== serverDefaults.fallback.enabled ||
    aiRouting.fallback.provider !== serverDefaults.fallback.provider ||
    aiRouting.fallback.model !== serverDefaults.fallback.model;

  const isSamePrimaryAndFallback =
    aiRouting.fallback.enabled &&
    aiRouting.primary.provider === aiRouting.fallback.provider &&
    aiRouting.primary.model === aiRouting.fallback.model;

  const handlePrimaryProviderChange = (provider: AiProviderId) => {
    const def = AI_PROVIDER_CATALOG[provider];
    setCustomPrimaryMode(false);
    setAiRouting({
      ...aiRouting,
      primary: {
        provider,
        model: def.defaultModel,
      },
    });
  };

  const handleFallbackProviderChange = (provider: AiProviderId) => {
    const def = AI_PROVIDER_CATALOG[provider];
    const fallbackCandidate =
      provider === 'gemini' ? 'gemini-3.1-flash-lite' : def.presets[1]?.id || def.defaultModel;
    setCustomFallbackMode(false);
    setAiRouting({
      ...aiRouting,
      fallback: {
        ...aiRouting.fallback,
        provider,
        model: fallbackCandidate,
      },
    });
  };

  const handleResetAiRouting = () => {
    resetAiRoutingToDefaults();
    const nextPrimaryDef = AI_PROVIDER_CATALOG[serverDefaults.primary.provider];
    const nextFallbackDef = AI_PROVIDER_CATALOG[serverDefaults.fallback.provider];
    setCustomPrimaryMode(!nextPrimaryDef.presets.some((p) => p.id === serverDefaults.primary.model));
    setCustomFallbackMode(!nextFallbackDef.presets.some((p) => p.id === serverDefaults.fallback.model));
  };

  return (
    <div ref={scrollRef} className="flex-1 overflow-y-auto bg-[#FAF7F2] dark:bg-[#151413] px-3 sm:px-8 lg:px-14 py-3 sm:py-8">
      <div className="max-w-4xl mx-auto space-y-4 sm:space-y-8">
        {/* Minimal Clean Header */}
        <div className="border-b border-[#E8E2D8] dark:border-[#2F2B28] pb-2.5 sm:pb-4">
          <h1 className="font-serif text-2xl sm:text-3xl font-medium tracking-tight text-[#221F1D] dark:text-[#EDE8E1]">
            Settings
          </h1>
        </div>

        {/* Account & Security */}
        <div className="p-3.5 sm:p-6 rounded-2xl bg-white dark:bg-[#1E1C1A] border border-[#E8E2D8] dark:border-[#2F2B28] shadow-xs space-y-3 sm:space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-[#9A3412]/10 dark:bg-[#EA580C]/20 text-[#9A3412] dark:text-[#EA580C] flex items-center justify-center shrink-0">
                <Shield size={16} />
              </div>
              <div className="min-w-0">
                <h2 className="font-serif text-base sm:text-lg font-medium text-[#221F1D] dark:text-[#EDE8E1]">
                  Akun &amp; Keamanan
                </h2>
                <p className="text-xs text-[#6B635B] dark:text-[#A8A196] truncate">
                  {authUser
                    ? `Masuk sebagai ${authUser.email}`
                    : 'Sedang menggunakan Mode Lokal tanpa login Supabase.'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {authUser ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setShowPasswordForm((prev) => !prev);
                      setPasswordNotice(null);
                    }}
                    className="px-3 py-1.5 rounded-xl border border-[#E8E2D8] dark:border-[#2F2B28] bg-[#FAF7F2] dark:bg-[#221F1E] text-xs font-medium text-[#221F1D] dark:text-[#EDE8E1] hover:bg-[#ECE4DC] dark:hover:bg-[#272422] transition-colors flex items-center gap-1.5"
                  >
                    <KeyRound size={13} className="text-[#9A3412] dark:text-[#EA580C]" />
                    <span>{showPasswordForm ? 'Tutup' : 'Ganti Password'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={requestSignOut}
                    className="px-3 py-1.5 rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50/70 dark:bg-red-950/20 text-xs font-medium text-red-700 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-950/40 transition-colors flex items-center gap-1.5"
                  >
                    <LogOut size={13} />
                    <span>Keluar</span>
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={exitOfflineMode}
                    className="px-3.5 py-1.5 rounded-xl bg-[#9A3412] dark:bg-[#EA580C] text-white text-xs font-medium hover:bg-[#78280E] dark:hover:bg-[#C2410C] transition-colors flex items-center gap-1.5 shadow-xs"
                  >
                    <LogIn size={13} />
                    <span>Masuk / Hubungkan Akun</span>
                  </button>
                  <button
                    type="button"
                    onClick={requestWipeLocalExit}
                    className="px-3 py-1.5 rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50/70 dark:bg-red-950/20 text-xs font-medium text-red-700 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-950/40 transition-colors flex items-center gap-1.5"
                  >
                    <Trash2 size={13} />
                    <span>Hapus Data Lokal &amp; Keluar</span>
                  </button>
                </>
              )}
            </div>
          </div>

          {authUser && showPasswordForm && (
            <form
              onSubmit={handleUpdatePassword}
              className="p-3.5 sm:p-4 rounded-xl bg-[#FAF7F2] dark:bg-[#151413] border border-[#E8E2D8] dark:border-[#2F2B28] space-y-3"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-mono text-[#9C9388] mb-1">
                    Password Baru (Min. 6 Karakter)
                  </label>
                  <input
                    type="password"
                    required
                    value={newPasswordInput}
                    onChange={(e) => setNewPasswordInput(e.target.value)}
                    placeholder="Password baru"
                    className="w-full text-xs px-3 py-2 rounded-xl border border-[#E8E2D8] dark:border-[#2F2B28] bg-white dark:bg-[#1E1C1A] text-[#221F1D] dark:text-[#EDE8E1] focus:outline-none focus:border-[#9A3412]"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-mono text-[#9C9388] mb-1">
                    Ulangi Password Baru
                  </label>
                  <input
                    type="password"
                    required
                    value={confirmPasswordInput}
                    onChange={(e) => setConfirmPasswordInput(e.target.value)}
                    placeholder="Konfirmasi password"
                    className="w-full text-xs px-3 py-2 rounded-xl border border-[#E8E2D8] dark:border-[#2F2B28] bg-white dark:bg-[#1E1C1A] text-[#221F1D] dark:text-[#EDE8E1] focus:outline-none focus:border-[#9A3412]"
                  />
                </div>
              </div>

              {passwordNotice && (
                <p
                  className={`text-xs ${
                    passwordNotice.ok
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-red-600 dark:text-red-400'
                  }`}
                >
                  {passwordNotice.msg}
                </p>
              )}

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={isUpdatingPassword}
                  className="px-4 py-1.5 rounded-xl bg-[#9A3412] dark:bg-[#EA580C] text-white text-xs font-medium hover:bg-[#78280E] disabled:opacity-60 transition-colors shadow-xs flex items-center gap-1.5"
                >
                  {isUpdatingPassword && <Loader2 size={12} className="animate-spin" />}
                  <span>{isUpdatingPassword ? 'Menyimpan...' : 'Simpan Password'}</span>
                </button>
              </div>
            </form>
          )}
        </div>

        {/* Multi-Provider AI & Model Routing */}
        <div className="p-3.5 sm:p-6 rounded-2xl bg-[var(--surface-bg)] border border-[var(--border-subtle)] shadow-xs space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-[var(--accent-terracotta)]/10 text-[var(--accent-terracotta)] flex items-center justify-center shrink-0">
                <Cpu size={16} />
              </div>
              <div className="min-w-0">
                <h2 className="font-serif text-base sm:text-lg font-medium text-[var(--text-primary)]">
                  Model &amp; Provider AI
                </h2>
                <p className="text-xs text-[var(--text-secondary)] leading-snug">
                  Pilih model Utama &amp; Fallback lintas provider. Kredensial dikelola aman lewat environment server.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => void refreshAiHealth()}
              disabled={aiHealthLoading}
              className="px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--canvas-bg)] text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-hover)] disabled:opacity-60 transition-colors flex items-center gap-1.5 shrink-0 self-start sm:self-auto whitespace-nowrap"
            >
              <RefreshCw size={12} className={aiHealthLoading ? 'animate-spin' : ''} />
              <span>{aiHealthLoading ? 'Memeriksa...' : 'Cek Status Server'}</span>
            </button>
          </div>

          {/* Server Provider Readiness Grid */}
          <div className="space-y-2 pt-2 border-t border-[var(--border-subtle)]/70">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                Kesiapan Provider di Server
              </span>
              {aiHealth && (
                <span className="text-[11px] font-mono tabular-nums text-[var(--text-tertiary)]">
                  Runtime: {aiHealth.runtime}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {AI_PROVIDER_ORDER.map((pid) => {
                const def = AI_PROVIDER_CATALOG[pid];
                const ready = aiHealth ? aiHealth.providersConfigured[pid] : pid === 'gemini';
                const isSelectedPrimary = aiRouting.primary.provider === pid;
                return (
                  <button
                    key={pid}
                    type="button"
                    onClick={() => handlePrimaryProviderChange(pid)}
                    className={`p-2.5 rounded-xl border text-left transition-colors ${
                      isSelectedPrimary
                        ? 'border-[var(--accent-terracotta)] bg-[var(--canvas-bg)]'
                        : 'border-[var(--border-subtle)] bg-[var(--surface-bg)] hover:bg-[var(--surface-subtle)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-[var(--text-primary)] truncate">
                        {def.label}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 text-[10px] font-mono shrink-0 ${
                          ready
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-[var(--text-tertiary)]'
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            ready ? 'bg-emerald-500' : 'bg-[var(--border-strong)]'
                          }`}
                        />
                        <span>{ready ? 'Siap' : 'Belum disetel'}</span>
                      </span>
                    </div>
                    <div className="text-[10px] font-mono text-[var(--text-tertiary)] mt-1 truncate">
                      {def.envVarHint}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Primary Model Selection */}
          <div className="pt-3 border-t border-[var(--border-subtle)]/70 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div>
                <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                  Model Utama (Primary)
                </h3>
                <p className="text-[11px] text-[var(--text-secondary)]">
                  Dipakai pertama kali untuk Synthesis, Koneksi, Tagging, Judul, Writing Companion, Outline, &amp; Ask Noesis.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCustomPrimaryMode((prev) => !prev)}
                className="text-[11px] font-mono text-[var(--accent-terracotta)] hover:underline whitespace-nowrap shrink-0"
              >
                {customPrimaryMode ? 'Pilih dari Preset' : 'Input Model ID Kustom'}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-mono text-[var(--text-tertiary)] mb-1">
                  Provider Utama
                </label>
                <select
                  value={aiRouting.primary.provider}
                  onChange={(e) => handlePrimaryProviderChange(e.target.value as AiProviderId)}
                  className="w-full text-xs px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--canvas-bg)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-terracotta)]"
                >
                  {AI_PROVIDER_ORDER.map((pid) => {
                    const def = AI_PROVIDER_CATALOG[pid];
                    const ready = aiHealth ? aiHealth.providersConfigured[pid] : pid === 'gemini';
                    return (
                      <option key={pid} value={pid}>
                        {def.label} {ready ? '— Siap' : '— Belum disetel di server'}
                      </option>
                    );
                  })}
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-mono text-[var(--text-tertiary)] mb-1">
                  {customPrimaryMode ? 'Model ID Kustom (Utama)' : 'Model Utama'}
                </label>
                {!customPrimaryMode ? (
                  <select
                    value={primaryPresetMatch ? aiRouting.primary.model : '__custom__'}
                    onChange={(e) => {
                      if (e.target.value === '__custom__') {
                        setCustomPrimaryMode(true);
                        return;
                      }
                      setAiRouting({
                        ...aiRouting,
                        primary: { ...aiRouting.primary, model: e.target.value },
                      });
                    }}
                    className="w-full text-xs px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--canvas-bg)] text-[var(--text-primary)] font-mono focus:outline-none focus:border-[var(--accent-terracotta)]"
                  >
                    {primaryProviderDef.presets.map((preset) => (
                      <option key={preset.id} value={preset.id}>
                        {preset.label} ({preset.id})
                      </option>
                    ))}
                    <option value="__custom__">+ Tulis Model ID Kustom...</option>
                  </select>
                ) : (
                  <div className="relative">
                    <input
                      type="text"
                      value={primaryModelDraft}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setPrimaryModelDraft(raw);
                        const trimmed = raw.trim();
                        if (trimmed) {
                          setAiRouting({
                            ...aiRouting,
                            primary: { ...aiRouting.primary, model: trimmed },
                          });
                        }
                      }}
                      onBlur={() => {
                        if (!primaryModelDraft.trim()) {
                          setPrimaryModelDraft(aiRouting.primary.model);
                        }
                      }}
                      placeholder={primaryProviderDef.customModelPlaceholder}
                      className="w-full text-xs pl-3 pr-8 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--canvas-bg)] text-[var(--text-primary)] font-mono focus:outline-none focus:border-[var(--accent-terracotta)]"
                    />
                    {primaryModelDraft.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setPrimaryModelDraft('')}
                        aria-label="Hapus teks model utama"
                        className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-md text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] transition-colors"
                      >
                        <X size={12} />
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>

            {primaryPresetMatch && !customPrimaryMode && (
              <p className="text-[11px] text-[var(--text-secondary)]">
                {primaryPresetMatch.note}
              </p>
            )}

            {!primaryConfigured && (
              <div className="p-2.5 rounded-xl bg-amber-50/80 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-900/50 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-amber-900 dark:text-amber-200">
                <div className="flex items-start gap-2">
                  <AlertTriangle size={14} className="shrink-0 mt-0.5" />
                  <span>
                    <strong className="font-medium">{primaryProviderDef.label}</strong> belum dikonfigurasi di server. Tambahkan{' '}
                    <code className="font-mono text-[11px]">{primaryProviderDef.envVarHint}</code> pada environment server agar bisa dipakai.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleResetAiRouting}
                  className="px-2.5 py-1 rounded-lg border border-amber-400/50 text-[11px] font-medium hover:bg-amber-500/10 whitespace-nowrap shrink-0 self-start sm:self-auto"
                >
                  Pakai Default Server
                </button>
              </div>
            )}
          </div>

          {/* Fallback Model Selection */}
          <div className="pt-3 border-t border-[var(--border-subtle)]/70 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                  Fallback Otomatis (Cadangan Lintas Provider)
                </h3>
                <p className="text-[11px] text-[var(--text-secondary)]">
                  Jika Model Utama gagal &amp; retry setelah {((aiHealth?.retryDelayMs ?? 2500) / 1000).toFixed(1).replace('.0', '')} detik tetap gagal, alihkan otomatis ke model cadangan.
                </p>
              </div>
              <button
                type="button"
                aria-label="Aktifkan Fallback Otomatis"
                onClick={() =>
                  setAiRouting({
                    ...aiRouting,
                    fallback: { ...aiRouting.fallback, enabled: !aiRouting.fallback.enabled },
                  })
                }
                className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors shrink-0 ${
                  aiRouting.fallback.enabled
                    ? 'bg-[var(--accent-terracotta)]'
                    : 'bg-[var(--border-subtle)]'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                    aiRouting.fallback.enabled ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            {aiRouting.fallback.enabled && (
              <div className="space-y-3">
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => setCustomFallbackMode((prev) => !prev)}
                    className="text-[11px] font-mono text-[var(--accent-terracotta)] hover:underline whitespace-nowrap"
                  >
                    {customFallbackMode ? 'Pilih Fallback dari Preset' : 'Input Model ID Fallback Kustom'}
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10px] font-mono text-[var(--text-tertiary)] mb-1">
                      Provider Fallback
                    </label>
                    <select
                      value={aiRouting.fallback.provider}
                      onChange={(e) => handleFallbackProviderChange(e.target.value as AiProviderId)}
                      className="w-full text-xs px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--canvas-bg)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-terracotta)]"
                    >
                      {AI_PROVIDER_ORDER.map((pid) => {
                        const def = AI_PROVIDER_CATALOG[pid];
                        const ready = aiHealth ? aiHealth.providersConfigured[pid] : pid === 'gemini';
                        return (
                          <option key={pid} value={pid}>
                            {def.label} {ready ? '— Siap' : '— Belum disetel di server'}
                          </option>
                        );
                      })}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10px] font-mono text-[var(--text-tertiary)] mb-1">
                      {customFallbackMode ? 'Model ID Kustom (Fallback)' : 'Model Fallback'}
                    </label>
                    {!customFallbackMode ? (
                      <select
                        value={fallbackPresetMatch ? aiRouting.fallback.model : '__custom__'}
                        onChange={(e) => {
                          if (e.target.value === '__custom__') {
                            setCustomFallbackMode(true);
                            return;
                          }
                          setAiRouting({
                            ...aiRouting,
                            fallback: { ...aiRouting.fallback, model: e.target.value },
                          });
                        }}
                        className="w-full text-xs px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--canvas-bg)] text-[var(--text-primary)] font-mono focus:outline-none focus:border-[var(--accent-terracotta)]"
                      >
                        {fallbackProviderDef.presets.map((preset) => (
                          <option key={preset.id} value={preset.id}>
                            {preset.label} ({preset.id})
                          </option>
                        ))}
                        <option value="__custom__">+ Tulis Model ID Kustom...</option>
                      </select>
                    ) : (
                      <div className="relative">
                        <input
                          type="text"
                          value={fallbackModelDraft}
                          onChange={(e) => {
                            const raw = e.target.value;
                            setFallbackModelDraft(raw);
                            const trimmed = raw.trim();
                            if (trimmed) {
                              setAiRouting({
                                ...aiRouting,
                                fallback: { ...aiRouting.fallback, model: trimmed },
                              });
                            }
                          }}
                          onBlur={() => {
                            if (!fallbackModelDraft.trim()) {
                              setFallbackModelDraft(aiRouting.fallback.model);
                            }
                          }}
                          placeholder={fallbackProviderDef.customModelPlaceholder}
                          className="w-full text-xs pl-3 pr-8 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--canvas-bg)] text-[var(--text-primary)] font-mono focus:outline-none focus:border-[var(--accent-terracotta)]"
                        />
                        {fallbackModelDraft.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setFallbackModelDraft('')}
                            aria-label="Hapus teks model fallback"
                            className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-md text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] transition-colors"
                          >
                            <X size={12} />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {!fallbackConfigured && (
                  <p className="text-[11px] text-amber-700 dark:text-amber-300">
                    Catatan: Provider fallback ({fallbackProviderDef.label}) belum disetel di server ({fallbackProviderDef.envVarHint}).
                  </p>
                )}

                {isSamePrimaryAndFallback && (
                  <p className="text-[11px] text-amber-700 dark:text-amber-300">
                    Model Utama dan Fallback saat ini sama. Pilih model atau provider cadangan yang berbeda agar jalur fallback aktif.
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Summary & Reset Row */}
          <div className="pt-3 border-t border-[var(--border-subtle)]/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px]">
            <span className="font-mono tabular-nums text-[var(--text-tertiary)] truncate">
              Default server: {getProviderLabel(serverDefaults.primary.provider)} · {serverDefaults.primary.model}
              {serverDefaults.fallback.enabled
                ? ` -> ${getProviderLabel(serverDefaults.fallback.provider)} · ${serverDefaults.fallback.model}`
                : ' (tanpa fallback)'}
            </span>
            {isCustomRoutingActive && (
              <button
                type="button"
                onClick={handleResetAiRouting}
                className="text-xs font-medium text-[var(--accent-terracotta)] hover:underline whitespace-nowrap shrink-0 self-start sm:self-auto"
              >
                Reset ke Default Server
              </button>
            )}
          </div>
        </div>

        {/* AI Semantic Search Control */}
        <div className="p-3.5 sm:p-6 rounded-2xl bg-white dark:bg-[#1E1C1A] border border-[#E8E2D8] dark:border-[#2F2B28] shadow-xs space-y-3 sm:space-y-4">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-[#9A3412]/10 dark:bg-[#EA580C]/20 text-[#9A3412] dark:text-[#EA580C] flex items-center justify-center shrink-0">
              <Sparkles size={16} />
            </div>
            <h2 className="font-serif text-base sm:text-lg font-medium text-[#221F1D] dark:text-[#EDE8E1]">
              AI Semantic Search
            </h2>
          </div>

          {/* Default Mode Toggle */}
          <div className="flex items-center justify-between pt-3 border-t border-[#E8E2D8]/60 dark:border-[#2F2B28]/60">
            <span className="text-xs font-medium text-[#221F1D] dark:text-[#EDE8E1]">
              Aktifkan AI Semantic Search Secara Default
            </span>
            <button
              type="button"
              onClick={() => setIsSemanticSearch(!isSemanticSearch)}
              className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors shrink-0 ${
                isSemanticSearch ? 'bg-[#9A3412] dark:bg-[#EA580C]' : 'bg-[#E8E2D8] dark:bg-[#3D3834]'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                  isSemanticSearch ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          {/* Sensitivity Levels */}
          <div className="pt-3 border-t border-[#E8E2D8]/60 dark:border-[#2F2B28]/60 space-y-2.5">
            <span className="text-xs font-medium text-[#221F1D] dark:text-[#EDE8E1] block">
              Tingkat Sensitivitas Kemiripan
            </span>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 sm:gap-3 pt-1">
              {[
                {
                  id: 'broad',
                  label: 'Santai (0.35)',
                  desc: 'Cakupan luas, ide & topik umum yang berkaitan.',
                },
                {
                  id: 'standard',
                  label: 'Standar (0.45)',
                  desc: 'Keseimbangan optimal konteks dan ketepatan.',
                },
                {
                  id: 'strict',
                  label: 'Ketat (0.60)',
                  desc: 'Hanya catatan dengan konsep yang sangat erat.',
                },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setSemanticSensitivity(opt.id as any)}
                  className={`p-2.5 sm:p-3 rounded-xl border text-left transition-all ${
                    semanticSensitivity === opt.id
                      ? 'border-[#9A3412] bg-[#FAF7F2] dark:bg-[#272422] text-[#9A3412] dark:text-[#EA580C] shadow-2xs'
                      : 'border-[#E8E2D8] dark:border-[#2F2B28] text-[#6B635B] dark:text-[#A8A196] hover:bg-[#FAF7F2] dark:hover:bg-[#221F1E]'
                  }`}
                >
                  <div className="text-xs font-medium">{opt.label}</div>
                  <div className="text-[10px] text-[#9C9388] mt-0.5 leading-snug">
                    {opt.desc}
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Supabase & pgvector SQL Schema - Compact & Streamlined */}
        <div className="p-3.5 sm:p-6 rounded-2xl bg-white dark:bg-[#1E1C1A] border border-[#E8E2D8] dark:border-[#2F2B28] shadow-xs space-y-3 sm:space-y-4">
          {/* Header Row */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-[#9A3412]/10 dark:bg-[#EA580C]/20 text-[#9A3412] dark:text-[#EA580C] flex items-center justify-center shrink-0">
                <Database size={16} />
              </div>
              <div>
                <h2 className="font-serif text-base sm:text-lg font-medium text-[#221F1D] dark:text-[#EDE8E1]">
                  Supabase & pgvector Schema
                </h2>
                <div className="flex items-center gap-1.5 mt-0.5">
                  <span
                    className={`w-2 h-2 rounded-full ${
                      isSupabaseConnected ? 'bg-emerald-500' : 'bg-amber-500'
                    }`}
                  />
                  <span className="text-xs font-mono text-[#6B635B] dark:text-[#A8A196]">
                    {isSupabaseConnected && authUser
                      ? 'Connected (Realtime Active)'
                      : isSupabaseConnected
                      ? 'Server Ready (Mode Lokal)'
                      : 'Env Supabase Belum Disetel'}
                  </span>
                </div>
              </div>
            </div>

            {/* Quick Actions */}
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleCopySQL}
                className={`px-3 py-1.5 rounded-xl text-xs font-medium transition-all shadow-xs flex items-center gap-1.5 ${
                  copiedSql
                    ? 'bg-emerald-600 text-white'
                    : 'bg-[#9A3412] dark:bg-[#EA580C] text-white hover:bg-[#78280E] dark:hover:bg-[#C2410C]'
                }`}
              >
                {copiedSql ? <Check size={13} /> : <Copy size={13} />}
                <span>{copiedSql ? 'Tersalin!' : 'Copy SQL Script'}</span>
              </button>
            </div>
          </div>

          {/* Sync status button when connected & logged in */}
          {isSupabaseConnected && authUser && (
            <div className="flex items-center justify-between p-3 rounded-xl bg-[#FAF7F2] dark:bg-[#221F1E] border border-[#E8E2D8] dark:border-[#2F2B28] text-xs">
              <span className="text-[#6B635B] dark:text-[#A8A196]">Sinkronisasi data lokal ke Supabase cloud:</span>
              <button
                type="button"
                onClick={handleSyncAll}
                disabled={isSyncingAll}
                className="px-3 py-1 rounded-lg border border-[#9A3412] text-[#9A3412] dark:text-[#EA580C] hover:bg-[#9A3412]/10 text-xs font-medium transition-colors flex items-center gap-1.5"
              >
                <Database size={12} />
                <span>{isSyncingAll ? 'Syncing...' : 'Sync All'}</span>
              </button>
            </div>
          )}

          {syncResult && (
            <p className="text-xs font-mono text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/30 p-2.5 rounded-xl border border-emerald-200 dark:border-emerald-900/40">
              {syncResult}
            </p>
          )}

          {/* Collapsible SQL Script Preview Box */}
          <div className="pt-1">
            <button
              type="button"
              onClick={() => setShowSqlPreview((prev) => !prev)}
              className="w-full flex items-center justify-between text-xs text-[#6B635B] dark:text-[#A8A196] hover:text-[#221F1D] dark:hover:text-[#EDE8E1] py-1 transition-colors"
            >
              <span className="flex items-center gap-1.5 font-mono text-[11px]">
                <Code2 size={13} className="text-[#9A3412] dark:text-[#EA580C]" />
                <span>{showSqlPreview ? 'Sembunyikan Preview SQL' : 'Lihat Skrip SQL Supabase'}</span>
              </span>
              {showSqlPreview ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </button>

            {showSqlPreview && (
              <div className="mt-2 relative rounded-xl border border-[#E8E2D8] dark:border-[#2F2B28] bg-[#FAF7F2] dark:bg-[#151413] p-3 max-h-48 overflow-y-auto animate-in fade-in duration-150">
                <pre className="text-[10px] font-mono leading-relaxed text-[#6B635B] dark:text-[#A8A196] whitespace-pre select-all">
                  {SUPABASE_SQL_SCRIPT}
                </pre>
              </div>
            )}
          </div>
        </div>

        {/* Data Management & Preservation */}
        <div className="p-3.5 sm:p-6 rounded-2xl bg-white dark:bg-[#1E1C1A] border border-[#E8E2D8] dark:border-[#2F2B28] shadow-xs space-y-3 sm:space-y-4">
          <div>
            <h2 className="font-serif text-base sm:text-lg font-medium text-[#221F1D] dark:text-[#EDE8E1]">
              Data Archive & Backup
            </h2>
            <p className="text-xs text-[#6B635B] dark:text-[#A8A196] mt-0.5">
              Simpan cadangan data catatan atau kembalikan ke kondisi awal.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <button
              onClick={handleExportJSON}
              className="px-3.5 py-2 rounded-xl bg-[#221F1D] dark:bg-[#EDE8E1] text-white dark:text-[#151413] text-xs font-medium hover:bg-[#383330] dark:hover:bg-white transition-colors flex items-center gap-2 shadow-xs"
            >
              <Download size={13} />
              <span>{copiedExport ? 'Tersimpan!' : 'Export Backup (JSON)'}</span>
            </button>

            <button
              type="button"
              onClick={handleResetData}
              className="px-3.5 py-2 rounded-xl border border-[#E8E2D8] dark:border-[#2F2B28] text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/20 transition-colors flex items-center gap-1.5"
            >
              <RotateCcw size={13} />
              <span>Reset Data</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
