import React, { useState, useMemo, useEffect } from 'react';
import { Note, Fragment, Project, ProjectStatus, ProjectWritingMode } from '../../types';
import { cleanTextForEmbedding } from '../../lib/cloudflareEmbedding';
import { formatProjectDeadline } from '../../lib/projectMaster';
import {
  X,
  Search,
  Check,
  BookOpen,
  Feather,
  Sparkles,
  Calendar,
  ChevronDown,
  ChevronUp,
  FileText,
  Layers,
} from 'lucide-react';
import { MobileBottomSheet } from '../MobileBottomSheet';

interface ProjectFormModalProps {
  isOpen: boolean;
  editingProject?: Project | null;
  onClose: () => void;
  onSubmit: (data: {
    title: string;
    description: string;
    mode: ProjectWritingMode;
    status: ProjectStatus;
    deadline: string;
    initialSections: string[];
  }) => void;
}

export const ProjectFormModal: React.FC<ProjectFormModalProps> = ({
  isOpen,
  editingProject,
  onClose,
  onSubmit,
}) => {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [mode, setMode] = useState<ProjectWritingMode>('single');
  const [status, setStatus] = useState<ProjectStatus>('active');
  const [deadline, setDeadline] = useState('');
  const [sectionsText, setSectionsText] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);

  const editingSectionCount = (editingProject?.sections || []).length;
  const canSwitchToSingle = !editingProject || editingSectionCount <= 1;

  useEffect(() => {
    if (!isOpen) return;
    if (editingProject) {
      setTitle(editingProject.title || '');
      setDescription(editingProject.description || '');
      setMode(editingProject.mode === 'single' ? 'single' : 'structured');
      setStatus(editingProject.status === 'review' ? 'active' : editingProject.status || 'active');
      setDeadline(editingProject.deadline || '');
      setSectionsText('');
      setShowAdvanced(true);
    } else {
      setTitle('');
      setDescription('');
      setMode('single');
      setStatus('active');
      setDeadline('');
      setSectionsText('');
      setShowAdvanced(false);
    }
  }, [isOpen, editingProject]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const initialSections =
      mode === 'structured'
        ? sectionsText
            .split('\n')
            .map((line) => line.trim())
            .filter(Boolean)
        : [];
    onSubmit({
      title: title.trim(),
      description: description.trim(),
      mode,
      status,
      deadline: deadline.trim(),
      initialSections,
    });
  };

  return (
    <MobileBottomSheet
      isOpen={isOpen}
      onClose={onClose}
      ariaLabel={editingProject ? 'Pengaturan Project' : 'Buat Project Baru'}
      desktopVariant="modal"
      desktopClassName="md:max-w-lg"
      header={
        <div className="px-4 py-3 sm:px-5 border-b border-[#E8E2D8] dark:border-[#2F2B28] flex items-center justify-between shrink-0 bg-[#FAF7F2] dark:bg-[#1E1C1A]">
          <h3 className="font-serif text-lg sm:text-xl font-medium text-[#221F1D] dark:text-[#EDE8E1]">
            {editingProject ? 'Pengaturan Project' : 'Buat Project Baru'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="p-1.5 rounded-lg text-[#9C9388] hover:text-[#221F1D] dark:hover:text-[#EDE8E1]"
          >
            <X size={16} />
          </button>
        </div>
      }
    >
      <form onSubmit={handleSubmit} className="flex-1 min-h-0 flex flex-col overflow-hidden">
        <div className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-3.5">
          <div>
            <label className="block text-[11px] font-mono uppercase tracking-wider text-[#9C9388] mb-1">
              Nama Project
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Misal: Artikel Kebiasaan Fokus, Rangkuman Riset, atau Draf Buku..."
              className="w-full text-xs sm:text-sm px-3 py-2.5 rounded-xl border border-[#E8E2D8] dark:border-[#2F2B28] bg-white dark:bg-[#221F1E] text-[#221F1D] dark:text-[#EDE8E1] focus:outline-none focus:border-[#9A3412] dark:focus:border-[#EA580C]"
              autoFocus={typeof window !== 'undefined' && window.innerWidth >= 768}
            />
          </div>

          {/* Format Project */}
          <div>
            <label className="block text-[11px] font-mono uppercase tracking-wider text-[#9C9388] mb-1.5">
              Format Project
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={!canSwitchToSingle}
                onClick={() => setMode('single')}
                className={`p-2.5 rounded-xl border text-left transition-colors flex flex-col gap-1 ${
                  mode === 'single'
                    ? 'border-[#9A3412] dark:border-[#EA580C] bg-[#9A3412]/10 dark:bg-[#EA580C]/15 text-[#9A3412] dark:text-[#EA580C]'
                    : 'border-[#E8E2D8] dark:border-[#2F2B28] bg-white dark:bg-[#221F1E] text-[#221F1D] dark:text-[#EDE8E1]'
                } disabled:opacity-45 disabled:cursor-not-allowed`}
              >
                <span className="inline-flex items-center gap-1.5 text-xs font-medium">
                  <FileText size={13} />
                  <span>Tulisan Tunggal</span>
                </span>
                <span className="text-[11px] text-[#6B635B] dark:text-[#A8A196] leading-snug">
                  Artikel, esai, skrip — 1 kanvas utuh
                </span>
              </button>

              <button
                type="button"
                onClick={() => setMode('structured')}
                className={`p-2.5 rounded-xl border text-left transition-colors flex flex-col gap-1 ${
                  mode === 'structured'
                    ? 'border-[#9A3412] dark:border-[#EA580C] bg-[#9A3412]/10 dark:bg-[#EA580C]/15 text-[#9A3412] dark:text-[#EA580C]'
                    : 'border-[#E8E2D8] dark:border-[#2F2B28] bg-white dark:bg-[#221F1E] text-[#221F1D] dark:text-[#EDE8E1]'
                }`}
              >
                <span className="inline-flex items-center gap-1.5 text-xs font-medium">
                  <Layers size={13} />
                  <span>Multi-Bagian</span>
                </span>
                <span className="text-[11px] text-[#6B635B] dark:text-[#A8A196] leading-snug">
                  Buku, modul, laporan — terbagi per bagian
                </span>
              </button>
            </div>
            {editingProject && !canSwitchToSingle && mode === 'structured' && (
              <p className="text-[11px] text-[#9C9388] mt-1.5 leading-snug">
                Project ini memiliki {editingSectionCount} bagian. Sisakan maksimal 1 bagian jika ingin mengubah ke Tulisan Tunggal.
              </p>
            )}
          </div>

          <div>
            <label className="block text-[11px] font-mono uppercase tracking-wider text-[#9C9388] mb-1">
              Tujuan / Ruang Lingkup (Opsional)
            </label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Tuliskan pertanyaan utama, ringkasan topik, atau tujuan yang ingin dicapai..."
              className="w-full min-h-[80px] text-xs sm:text-sm px-3 py-2.5 rounded-xl border border-[#E8E2D8] dark:border-[#2F2B28] bg-white dark:bg-[#221F1E] text-[#221F1D] dark:text-[#EDE8E1] focus:outline-none focus:border-[#9A3412] dark:focus:border-[#EA580C] leading-relaxed resize-y"
            />
          </div>

          {editingProject && (
            <div>
              <label className="block text-[11px] font-mono uppercase tracking-wider text-[#9C9388] mb-1.5">
                Status Project
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {(
                  [
                    { id: 'draft', label: 'Draf' },
                    { id: 'active', label: 'Aktif' },
                    { id: 'completed', label: 'Selesai' },
                    { id: 'archived', label: 'Arsip' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setStatus(opt.id)}
                    className={`px-2.5 py-2 rounded-xl border text-xs font-medium transition-colors ${
                      status === opt.id
                        ? 'border-[#9A3412] dark:border-[#EA580C] bg-[#9A3412]/10 dark:bg-[#EA580C]/15 text-[#9A3412] dark:text-[#EA580C]'
                        : 'border-[#E8E2D8] dark:border-[#2F2B28] bg-white dark:bg-[#221F1E] text-[#6B635B] dark:text-[#A8A196]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {!editingProject && (
            <div className="pt-0.5">
              <button
                type="button"
                onClick={() => setShowAdvanced((prev) => !prev)}
                className="text-xs font-medium text-[#6B635B] dark:text-[#A8A196] hover:text-[#9A3412] dark:hover:text-[#EA580C] flex items-center gap-1.5 transition-colors"
              >
                {showAdvanced ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                <span>
                  {mode === 'single'
                    ? 'Opsi Lanjutan (Status awal & target tanggal)'
                    : 'Opsi Lanjutan (Status awal, target tanggal, & bagian)'}
                </span>
              </button>
            </div>
          )}

          {(editingProject || showAdvanced) && (
            <div className="space-y-3.5 pt-1">
              {!editingProject && (
                <div>
                  <label className="block text-[11px] font-mono uppercase tracking-wider text-[#9C9388] mb-1.5">
                    Tahap Awal
                  </label>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(
                      [
                        { id: 'active', label: 'Aktif (Langsung Garap)' },
                        { id: 'draft', label: 'Draf (Kumpulkan Ide)' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setStatus(opt.id)}
                        className={`px-2.5 py-2 rounded-xl border text-xs font-medium transition-colors ${
                          status === opt.id
                            ? 'border-[#9A3412] dark:border-[#EA580C] bg-[#9A3412]/10 dark:bg-[#EA580C]/15 text-[#9A3412] dark:text-[#EA580C]'
                            : 'border-[#E8E2D8] dark:border-[#2F2B28] bg-white dark:bg-[#221F1E] text-[#6B635B] dark:text-[#A8A196]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-[11px] font-mono uppercase tracking-wider text-[#9C9388]">
                    Target Waktu (Tanggal Selesai)
                  </label>
                  {deadline && (
                    <button
                      type="button"
                      onClick={() => setDeadline('')}
                      className="text-[11px] text-[#9A3412] dark:text-[#EA580C] hover:underline"
                    >
                      Hapus Tanggal
                    </button>
                  )}
                </div>
                <input
                  type="date"
                  value={/^\d{4}-\d{2}-\d{2}$/.test(deadline) ? deadline : ''}
                  onChange={(e) => setDeadline(e.target.value)}
                  className="w-full text-xs px-3 py-2 rounded-xl border border-[#E8E2D8] dark:border-[#2F2B28] bg-white dark:bg-[#221F1E] text-[#221F1D] dark:text-[#EDE8E1] focus:outline-none focus:border-[#9A3412] dark:focus:border-[#EA580C]"
                />
                {deadline && (
                  <p className="text-[11px] text-[#6B635B] dark:text-[#A8A196] mt-1.5 flex items-center gap-1.5 font-mono">
                    <Calendar size={12} className="text-[#9A3412] dark:text-[#EA580C] shrink-0" />
                    <span>Target: {formatProjectDeadline(deadline)}</span>
                  </p>
                )}
              </div>

              {!editingProject && mode === 'structured' && (
                <div>
                  <label className="block text-[11px] font-mono uppercase tracking-wider text-[#9C9388] mb-1">
                    Susunan Bagian Awal (Opsional, 1 baris per bagian)
                  </label>
                  <textarea
                    rows={3}
                    value={sectionsText}
                    onChange={(e) => setSectionsText(e.target.value)}
                    placeholder={'Pendahuluan\nArgumen Utama\nKesimpulan'}
                    className="w-full text-xs px-3 py-2 rounded-xl border border-[#E8E2D8] dark:border-[#2F2B28] bg-white dark:bg-[#221F1E] text-[#221F1D] dark:text-[#EDE8E1] focus:outline-none focus:border-[#9A3412] dark:focus:border-[#EA580C] resize-none"
                  />
                  <p className="text-[11px] text-[#9C9388] mt-1">
                    Kosongkan jika ingin mulai kosong — bagian bisa ditambah manual atau pakai AI Kerangka nanti.
                  </p>
                </div>
              )}
            </div>
          )}

        </div>

        <div className="px-4 py-3 sm:px-5 pb-[max(0.75rem,env(safe-area-inset-bottom))] flex justify-end gap-2 border-t border-[#E8E2D8] dark:border-[#2F2B28] shrink-0 bg-[#FAF7F2] dark:bg-[#1E1C1A]">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 text-xs text-[#6B635B] dark:text-[#A8A196] hover:underline"
          >
            Batal
          </button>
          <button
            type="submit"
            className="px-4 py-2 bg-[#9A3412] dark:bg-[#EA580C] text-white rounded-xl text-xs font-medium hover:bg-[#78280E] dark:hover:bg-[#C2410C] transition-colors"
          >
            {editingProject ? 'Simpan Perubahan' : 'Buat Project'}
          </button>
        </div>
      </form>
    </MobileBottomSheet>
  );
};

interface LinkMaterialsModalProps {
  isOpen: boolean;
  project: Project;
  notes: Note[];
  fragments: Fragment[];
  onClose: () => void;
  onToggleLink: (kind: 'note' | 'fragment', itemId: string, currentlyLinked: boolean) => void;
}

export const LinkMaterialsModal: React.FC<LinkMaterialsModalProps> = ({
  isOpen,
  project,
  notes,
  fragments,
  onClose,
  onToggleLink,
}) => {
  const [query, setQuery] = useState('');
  const [kindFilter, setKindFilter] = useState<'all' | 'note' | 'synthesis' | 'fragment'>('all');

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setKindFilter('all');
    }
  }, [isOpen]);

  const noteIdSet = useMemo(() => new Set(project.noteIds || []), [project.noteIds]);
  const fragIdSet = useMemo(() => new Set(project.fragmentIds || []), [project.fragmentIds]);

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list: {
      id: string;
      kind: 'note' | 'fragment';
      subType: string;
      title: string;
      excerpt: string;
      isLinked: boolean;
      isSynthesis: boolean;
    }[] = [];

    if (kindFilter === 'all' || kindFilter === 'note' || kindFilter === 'synthesis') {
      for (const n of notes) {
        if (n.archived) continue;
        if (kindFilter === 'synthesis' && n.type !== 'synthesis') continue;
        if (kindFilter === 'note' && n.type === 'synthesis') continue;
        const text = `${n.title} ${cleanTextForEmbedding(n.content)} ${(n.tags || []).join(' ')}`.toLowerCase();
        if (q && !text.includes(q)) continue;
        list.push({
          id: n.id,
          kind: 'note',
          subType: n.type,
          title: n.title || 'Tanpa Judul',
          excerpt: n.excerpt || cleanTextForEmbedding(n.content).slice(0, 120),
          isLinked: noteIdSet.has(n.id),
          isSynthesis: n.type === 'synthesis',
        });
      }
    }

    if (kindFilter === 'all' || kindFilter === 'fragment') {
      for (const f of fragments) {
        const text = `${f.title} ${cleanTextForEmbedding(f.content)} ${(f.tags || []).join(' ')}`.toLowerCase();
        if (q && !text.includes(q)) continue;
        list.push({
          id: f.id,
          kind: 'fragment',
          subType: f.type,
          title: f.title || 'Tanpa Judul',
          excerpt: cleanTextForEmbedding(f.content).slice(0, 120),
          isLinked: fragIdSet.has(f.id),
          isSynthesis: false,
        });
      }
    }

    // Show linked items first or keep natural order
    list.sort((a, b) => Number(b.isLinked) - Number(a.isLinked));
    return list;
  }, [notes, fragments, noteIdSet, fragIdSet, query, kindFilter]);

  return (
    <MobileBottomSheet
      isOpen={isOpen}
      onClose={onClose}
      ariaLabel="Pilih Bahan untuk Project"
      desktopVariant="modal"
      desktopClassName="md:max-w-xl"
      header={
        <div className="px-4 py-3 sm:px-5 border-b border-[#E8E2D8] dark:border-[#2F2B28] flex items-center justify-between gap-2 shrink-0 bg-[#FAF7F2] dark:bg-[#1E1C1A]">
          <div className="min-w-0">
            <h3 className="font-serif text-base sm:text-lg font-medium text-[#221F1D] dark:text-[#EDE8E1]">
              Pilih Bahan untuk Project
            </h3>
            <p className="text-[11px] text-[#6B635B] dark:text-[#A8A196] truncate">
              Tautkan Catatan, Dokumen Synthesis, atau Fragment tanpa menduplikasi file.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="p-1.5 rounded-lg text-[#9C9388] hover:text-[#221F1D] dark:hover:text-[#EDE8E1] shrink-0"
          >
            <X size={16} />
          </button>
        </div>
      }
    >
      {/* Search + Filter Sub-bar (always pinned cleanly under header) */}
      <div className="px-3.5 sm:px-5 py-2.5 border-b border-[#E8E2D8]/80 dark:border-[#2F2B28] space-y-2.5 shrink-0 bg-white/40 dark:bg-[#191715]">
        <div className="relative">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#9C9388]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari judul, isi, atau #tag..."
            className="w-full pl-8 pr-3 py-2 text-xs rounded-xl border border-[#E8E2D8] dark:border-[#2F2B28] bg-white dark:bg-[#221F1E] text-[#221F1D] dark:text-[#EDE8E1] focus:outline-none focus:border-[#9A3412] dark:focus:border-[#EA580C]"
            autoFocus={typeof window !== 'undefined' && window.innerWidth >= 768}
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'all', label: 'Semua' },
            { id: 'note', label: 'Catatan' },
            { id: 'synthesis', label: 'Synthesis' },
            { id: 'fragment', label: 'Fragments' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setKindFilter(tab.id as any)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors ${
                kindFilter === tab.id
                  ? 'border-[#9A3412] dark:border-[#EA580C] bg-[#9A3412]/10 dark:bg-[#EA580C]/15 text-[#9A3412] dark:text-[#EA580C]'
                  : 'border-[#E8E2D8] dark:border-[#2F2B28] bg-white dark:bg-[#221F1E] text-[#6B635B] dark:text-[#A8A196]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto overscroll-contain p-3 sm:p-4 space-y-2">
          {items.length === 0 ? (
            <div className="py-10 text-center text-xs text-[#9C9388]">
              Tidak ada materi yang cocok dengan filter ini.
            </div>
          ) : (
            items.map((item) => (
              <button
                key={`${item.kind}-${item.id}`}
                type="button"
                onClick={() => onToggleLink(item.kind, item.id, item.isLinked)}
                className={`w-full text-left p-2.5 sm:p-3 rounded-xl border transition-colors flex items-start gap-2.5 ${
                  item.isLinked
                    ? 'bg-white dark:bg-[#272422] border-[#9A3412]/50 dark:border-[#EA580C]/50'
                    : 'bg-white/70 dark:bg-[#1E1C1A] border-[#E8E2D8] dark:border-[#2F2B28] hover:border-[#9A3412]/40'
                }`}
              >
                <div
                  className={`w-4 h-4 rounded-md border flex items-center justify-center shrink-0 mt-0.5 ${
                    item.isLinked
                      ? 'bg-[#9A3412] dark:bg-[#EA580C] border-[#9A3412] dark:border-[#EA580C] text-white'
                      : 'border-[#D6CEBE] dark:border-[#443E3A]'
                  }`}
                >
                  {item.isLinked && <Check size={11} />}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase">
                    {item.isSynthesis ? (
                      <span className="inline-flex items-center gap-1 text-[#9A3412] dark:text-[#EA580C] font-semibold">
                        <Sparkles size={10} />
                        Synthesis
                      </span>
                    ) : item.kind === 'fragment' ? (
                      <span className="inline-flex items-center gap-1 text-[#9A3412] dark:text-[#EA580C]">
                        <Feather size={10} />
                        Fragment · {item.subType}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[#6B635B] dark:text-[#A8A196]">
                        <BookOpen size={10} />
                        Catatan · {item.subType}
                      </span>
                    )}
                  </div>
                  <h4 className="font-serif text-sm font-medium text-[#221F1D] dark:text-[#EDE8E1] line-clamp-1 mt-0.5">
                    {item.title}
                  </h4>
                  {item.excerpt && (
                    <p className="text-[11px] text-[#6B635B] dark:text-[#A8A196] line-clamp-1 mt-0.5">
                      {item.excerpt}
                    </p>
                  )}
                </div>
              </button>
            ))
          )}
        </div>

      <div className="px-3.5 py-3 sm:px-5 pb-[max(0.75rem,env(safe-area-inset-bottom))] border-t border-[#E8E2D8] dark:border-[#2F2B28] flex items-center justify-between shrink-0 bg-[#FAF7F2] dark:bg-[#1E1C1A]">
        <span className="text-[11px] font-mono text-[#9C9388]">
          {project.noteIds.length} catatan · {(project.fragmentIds || []).length} fragments tertaut
        </span>
        <button
          type="button"
          onClick={onClose}
          className="px-4 py-2 rounded-xl bg-[#9A3412] dark:bg-[#EA580C] text-white text-xs font-medium hover:bg-[#78280E]"
        >
          Selesai
        </button>
      </div>
    </MobileBottomSheet>
  );
};
