import React, { useEffect, useState } from 'react';
import { BookMeta, BookReadStatus, Note } from '../types';
import { BookCoverThumb } from './BookCoverThumb';
import { BookSearchResult, searchBooksCatalog } from '../lib/bookSearch';
import { BookOpen, Link2, Loader2, Search, X } from 'lucide-react';

interface BookMetadataPanelProps {
  note: Note;
  sourceInput: string;
  onChangeSourceInput: (val: string) => void;
  onSaveSource: () => void;
  onUpdateNote: (updates: Partial<Note>) => void;
  onSyncNoteTitle?: (newTitle: string) => void;
}

const READ_STATUS_OPTIONS: { id: BookReadStatus; label: string }[] = [
  { id: 'want', label: 'Ingin Baca' },
  { id: 'reading', label: 'Dibaca' },
  { id: 'finished', label: 'Selesai' },
];

export const BookMetadataPanel: React.FC<BookMetadataPanelProps> = ({
  note,
  sourceInput,
  onChangeSourceInput,
  onSaveSource,
  onUpdateNote,
  onSyncNoteTitle,
}) => {
  const isBookMode = Boolean(note.bookMeta);

  const [bookTitle, setBookTitle] = useState(note.bookMeta?.bookTitle || '');
  const [author, setAuthor] = useState(note.bookMeta?.author || '');
  const [coverUrl, setCoverUrl] = useState(note.bookMeta?.coverUrl || '');
  const [readStatus, setReadStatus] = useState<BookReadStatus>(
    note.bookMeta?.readStatus || 'reading'
  );

  // Book catalog search state
  const [searchQuery, setSearchQuery] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchResults, setSearchResults] = useState<BookSearchResult[]>([]);
  const [hasSearched, setHasSearched] = useState(false);

  // Sync local form fields when switching notes or when remote sync updates note.bookMeta
  useEffect(() => {
    setBookTitle(note.bookMeta?.bookTitle || '');
    setAuthor(note.bookMeta?.author || '');
    setCoverUrl(note.bookMeta?.coverUrl || '');
    setReadStatus(note.bookMeta?.readStatus || 'reading');
  }, [
    note.id,
    note.bookMeta?.bookTitle,
    note.bookMeta?.author,
    note.bookMeta?.coverUrl,
    note.bookMeta?.readStatus,
  ]);

  useEffect(() => {
    setSearchQuery('');
    setSearchResults([]);
    setSearchError(null);
    setHasSearched(false);
  }, [note.id]);

  const commitBookMeta = (
    next: Partial<BookMeta>,
    options?: { syncSource?: boolean }
  ) => {
    const merged: BookMeta = {
      bookTitle: next.bookTitle !== undefined ? next.bookTitle : bookTitle,
      author: next.author !== undefined ? next.author : author,
      coverUrl: next.coverUrl !== undefined ? next.coverUrl : coverUrl,
      readStatus: next.readStatus !== undefined ? next.readStatus : readStatus,
    };

    const cleaned: BookMeta = {
      ...(merged.bookTitle?.trim() ? { bookTitle: merged.bookTitle.trim() } : {}),
      ...(merged.author?.trim() ? { author: merged.author.trim() } : {}),
      ...(merged.coverUrl?.trim() ? { coverUrl: merged.coverUrl.trim() } : {}),
      readStatus: merged.readStatus || 'reading',
    };

    const updates: Partial<Note> = { bookMeta: cleaned };
    if (options?.syncSource) {
      const formattedSource = [cleaned.bookTitle, cleaned.author]
        .filter(Boolean)
        .join(' — ');
      if (formattedSource) {
        updates.source = formattedSource;
        onChangeSourceInput(formattedSource);
      }
    }

    onUpdateNote(updates);
  };

  const handleSwitchMode = (target: 'general' | 'book') => {
    if (target === 'general') {
      if (!isBookMode) return;
      const fallbackSource =
        sourceInput.trim() ||
        [bookTitle.trim(), author.trim()].filter(Boolean).join(' — ');
      onChangeSourceInput(fallbackSource);
      onUpdateNote({
        bookMeta: undefined,
        source: fallbackSource || undefined,
      });
      return;
    }

    if (isBookMode) return;
    const initialTitle =
      note.title && note.title !== 'Untitled Note' ? note.title.trim() : '';
    const initialMeta: BookMeta = {
      ...(initialTitle ? { bookTitle: initialTitle } : {}),
      readStatus: 'reading',
    };
    setBookTitle(initialTitle);
    setAuthor('');
    setCoverUrl('');
    setReadStatus('reading');
    onUpdateNote({ bookMeta: initialMeta });
    if (initialTitle && !searchQuery) {
      setSearchQuery(initialTitle);
    }
  };

  const handleRunBookSearch = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const q = searchQuery.trim() || bookTitle.trim();
    if (!q) return;

    setIsSearching(true);
    setSearchError(null);
    setHasSearched(true);
    try {
      const items = await searchBooksCatalog(q);
      setSearchResults(items);
    } catch {
      setSearchError('Gagal memuat data buku. Coba cek koneksi internetmu.');
      setSearchResults([]);
    } finally {
      setIsSearching(false);
    }
  };

  const handlePickBook = (item: BookSearchResult) => {
    const cleanAuthor =
      item.author === 'Penulis tidak diketahui' ? '' : item.author;
    setBookTitle(item.title);
    setAuthor(cleanAuthor);
    setCoverUrl(item.coverUrl || '');

    const nextMeta: BookMeta = {
      bookTitle: item.title,
      ...(cleanAuthor ? { author: cleanAuthor } : {}),
      ...(item.coverUrl ? { coverUrl: item.coverUrl } : {}),
      readStatus,
    };

    const formattedSource = [item.title, cleanAuthor].filter(Boolean).join(' — ');
    onChangeSourceInput(formattedSource);

    const updates: Partial<Note> = {
      bookMeta: nextMeta,
      source: formattedSource || undefined,
    };

    const currentTitle = (note.title || '').trim();
    if (!currentTitle || currentTitle === 'Untitled Note') {
      updates.title = item.title;
      onSyncNoteTitle?.(item.title);
    }

    onUpdateNote(updates);
    setSearchResults([]);
    setHasSearched(false);
  };

  return (
    <div className="space-y-3">
      {/* Header + General / Book switcher */}
      <div className="flex items-center justify-between gap-2">
        <label className="block text-[11px] font-mono uppercase tracking-wider text-[#9C9388] dark:text-[#736C62]">
          {isBookMode ? 'Info Buku' : 'Source'}
        </label>
        <div className="inline-flex items-center p-0.5 rounded-lg bg-[#FAF7F2] dark:bg-[#171514] border border-[#E8E2D8] dark:border-[#2F2B28]">
          <button
            type="button"
            onClick={() => handleSwitchMode('general')}
            className={`px-2 py-0.5 text-[11px] font-medium rounded-md transition-colors flex items-center gap-1 whitespace-nowrap ${
              !isBookMode
                ? 'bg-white dark:bg-[#272422] text-[#221F1D] dark:text-[#EDE8E1] shadow-2xs'
                : 'text-[#6B635B] dark:text-[#A8A196] hover:text-[#221F1D] dark:hover:text-[#EDE8E1]'
            }`}
          >
            <Link2 size={11} />
            <span>Umum</span>
          </button>
          <button
            type="button"
            onClick={() => handleSwitchMode('book')}
            className={`px-2 py-0.5 text-[11px] font-medium rounded-md transition-colors flex items-center gap-1 whitespace-nowrap ${
              isBookMode
                ? 'bg-white dark:bg-[#272422] text-[#9A3412] dark:text-[#EA580C] shadow-2xs'
                : 'text-[#6B635B] dark:text-[#A8A196] hover:text-[#221F1D] dark:hover:text-[#EDE8E1]'
            }`}
          >
            <BookOpen size={11} />
            <span>Buku</span>
          </button>
        </div>
      </div>

      {!isBookMode ? (
        <input
          type="text"
          value={sourceInput}
          onChange={(e) => onChangeSourceInput(e.target.value)}
          onBlur={onSaveSource}
          placeholder="e.g. Seneca, Epistulae Morales atau URL"
          className="w-full text-xs px-3 py-2 rounded-xl border border-[#E8E2D8] dark:border-[#2F2B28] bg-white dark:bg-[#221F1E] text-[#221F1D] dark:text-[#EDE8E1] focus:outline-none focus:border-[#9A3412] dark:focus:border-[#EA580C]"
        />
      ) : (
        <div className="space-y-3">
          {/* Auto Book Lookup */}
          <form onSubmit={handleRunBookSearch} className="flex gap-1.5">
            <div className="relative flex-1 min-w-0">
              <Search
                size={13}
                className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#9C9388] pointer-events-none"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari judul / penulis buku..."
                className="w-full text-xs pl-8 pr-7 py-1.5 rounded-lg border border-[#E8E2D8] dark:border-[#2F2B28] bg-white dark:bg-[#221F1E] text-[#221F1D] dark:text-[#EDE8E1] placeholder:text-[#9C9388] focus:outline-none focus:border-[#9A3412] dark:focus:border-[#EA580C]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setSearchResults([]);
                    setHasSearched(false);
                    setSearchError(null);
                  }}
                  aria-label="Hapus pencarian buku"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-[#9C9388] hover:text-[#221F1D] dark:hover:text-[#EDE8E1]"
                >
                  <X size={12} />
                </button>
              )}
            </div>
            <button
              type="submit"
              disabled={isSearching || (!searchQuery.trim() && !bookTitle.trim())}
              className="px-2.5 py-1.5 rounded-lg bg-[#9A3412] dark:bg-[#EA580C] text-white text-xs font-medium hover:bg-[#78280E] dark:hover:bg-[#C2410C] disabled:opacity-50 transition-colors shrink-0 flex items-center gap-1 whitespace-nowrap"
            >
              {isSearching ? <Loader2 size={12} className="animate-spin" /> : 'Cari'}
            </button>
          </form>

          {/* Search Results Dropdown */}
          {searchError && (
            <p className="text-[11px] text-red-600 dark:text-red-400">{searchError}</p>
          )}
          {hasSearched && !isSearching && searchResults.length === 0 && !searchError && (
            <p className="text-[11px] text-[#6B635B] dark:text-[#A8A196] py-1">
              Buku tidak ditemukan. Kamu bisa isi detail atau tempel URL cover secara manual di bawah.
            </p>
          )}
          {searchResults.length > 0 && (
            <div className="max-h-56 overflow-y-auto rounded-xl border border-[#E8E2D8] dark:border-[#2F2B28] bg-white dark:bg-[#221F1E] divide-y divide-[#E8E2D8]/60 dark:divide-[#2F2B28]/60">
              {searchResults.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handlePickBook(item)}
                  className="w-full p-2 flex items-center gap-2.5 text-left hover:bg-[#FAF7F2] dark:hover:bg-[#2A2624] transition-colors"
                >
                  <BookCoverThumb
                    coverUrl={item.coverUrl}
                    title={item.title}
                    author={item.author}
                    size="xs"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-[#221F1D] dark:text-[#EDE8E1] truncate">
                      {item.title}
                    </p>
                    <p className="text-[11px] text-[#6B635B] dark:text-[#A8A196] truncate">
                      {item.author}
                      {item.year ? ` · ${item.year}` : ''}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          )}

          {/* Cover Preview + Title / Author */}
          <div className="flex items-start gap-3">
            <BookCoverThumb
              coverUrl={coverUrl}
              title={bookTitle || note.title}
              author={author}
              size="sm"
            />
            <div className="flex-1 min-w-0 space-y-2">
              <input
                type="text"
                value={bookTitle}
                onChange={(e) => setBookTitle(e.target.value)}
                onBlur={() => commitBookMeta({ bookTitle }, { syncSource: true })}
                placeholder="Judul buku..."
                className="w-full text-xs px-2.5 py-1.5 rounded-lg border border-[#E8E2D8] dark:border-[#2F2B28] bg-white dark:bg-[#221F1E] text-[#221F1D] dark:text-[#EDE8E1] placeholder:text-[#9C9388] focus:outline-none focus:border-[#9A3412] dark:focus:border-[#EA580C]"
              />
              <input
                type="text"
                value={author}
                onChange={(e) => setAuthor(e.target.value)}
                onBlur={() => commitBookMeta({ author }, { syncSource: true })}
                placeholder="Penulis..."
                className="w-full text-xs px-2.5 py-1.5 rounded-lg border border-[#E8E2D8] dark:border-[#2F2B28] bg-white dark:bg-[#221F1E] text-[#221F1D] dark:text-[#EDE8E1] placeholder:text-[#9C9388] focus:outline-none focus:border-[#9A3412] dark:focus:border-[#EA580C]"
              />
            </div>
          </div>

          {/* Cover URL */}
          <div>
            <input
              type="url"
              value={coverUrl}
              onChange={(e) => setCoverUrl(e.target.value)}
              onBlur={() => commitBookMeta({ coverUrl })}
              placeholder="URL gambar cover (opsional)..."
              className="w-full text-[11px] px-2.5 py-1.5 rounded-lg border border-[#E8E2D8] dark:border-[#2F2B28] bg-white dark:bg-[#221F1E] text-[#6B635B] dark:text-[#A8A196] placeholder:text-[#9C9388] focus:outline-none focus:border-[#9A3412] dark:focus:border-[#EA580C]"
            />
          </div>

          {/* Read Status */}
          <div>
            <span className="block text-[10px] font-mono uppercase tracking-wider text-[#9C9388] dark:text-[#736C62] mb-1">
              Status Baca
            </span>
            <div className="grid grid-cols-3 gap-1 p-0.5 rounded-lg bg-white dark:bg-[#221F1E] border border-[#E8E2D8] dark:border-[#2F2B28]">
              {READ_STATUS_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setReadStatus(opt.id);
                    commitBookMeta({ readStatus: opt.id });
                  }}
                  className={`py-1 px-1.5 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap truncate ${
                    readStatus === opt.id
                      ? 'bg-[#9A3412] dark:bg-[#EA580C] text-white shadow-2xs'
                      : 'text-[#6B635B] dark:text-[#A8A196] hover:bg-[#FAF7F2] dark:hover:bg-[#2A2624]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
