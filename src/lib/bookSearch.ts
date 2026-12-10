export interface BookSearchResult {
  id: string;
  title: string;
  author: string;
  coverUrl?: string;
  year?: string;
  provider: 'google' | 'openlibrary';
}

const fetchWithTimeout = async (url: string, timeoutMs = 7000): Promise<Response> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
};

const normalizeCoverUrl = (url?: string): string | undefined => {
  if (!url || typeof url !== 'string') return undefined;
  return url
    .trim()
    .replace(/^http:\/\//i, 'https://')
    .replace(/&edge=curl/gi, '');
};

const searchGoogleBooks = async (query: string): Promise<BookSearchResult[]> => {
  const url = `https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(
    query
  )}&maxResults=8&printType=books`;
  const res = await fetchWithTimeout(url);
  if (!res.ok) return [];
  const data = await res.json();
  if (!Array.isArray(data?.items)) return [];

  const results: BookSearchResult[] = [];
  for (const item of data.items) {
    const info = item?.volumeInfo;
    if (!info?.title) continue;
    const rawThumb =
      info.imageLinks?.thumbnail ||
      info.imageLinks?.smallThumbnail ||
      info.imageLinks?.medium;
    const authors = Array.isArray(info.authors) ? info.authors.filter(Boolean).join(', ') : '';
    const yearMatch = typeof info.publishedDate === 'string' ? info.publishedDate.match(/\d{4}/) : null;

    results.push({
      id: `gb:${item.id || info.title}`,
      title: String(info.title).trim(),
      author: authors || 'Penulis tidak diketahui',
      coverUrl: normalizeCoverUrl(rawThumb),
      year: yearMatch ? yearMatch[0] : undefined,
      provider: 'google',
    });
  }
  return results;
};

const searchOpenLibrary = async (query: string): Promise<BookSearchResult[]> => {
  const url = `https://openlibrary.org/search.json?q=${encodeURIComponent(
    query
  )}&limit=8&fields=key,title,author_name,cover_i,first_publish_year`;
  const res = await fetchWithTimeout(url);
  if (!res.ok) return [];
  const data = await res.json();
  if (!Array.isArray(data?.docs)) return [];

  const results: BookSearchResult[] = [];
  for (const doc of data.docs) {
    if (!doc?.title) continue;
    const authors = Array.isArray(doc.author_name) ? doc.author_name.filter(Boolean).slice(0, 2).join(', ') : '';
    const coverUrl =
      typeof doc.cover_i === 'number'
        ? `https://covers.openlibrary.org/b/id/${doc.cover_i}-M.jpg`
        : undefined;

    results.push({
      id: `ol:${doc.key || doc.title}`,
      title: String(doc.title).trim(),
      author: authors || 'Penulis tidak diketahui',
      coverUrl,
      year: doc.first_publish_year ? String(doc.first_publish_year) : undefined,
      provider: 'openlibrary',
    });
  }
  return results;
};

export const searchBooksCatalog = async (query: string): Promise<BookSearchResult[]> => {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const [googleRes, openLibRes] = await Promise.allSettled([
    searchGoogleBooks(trimmed),
    searchOpenLibrary(trimmed),
  ]);

  const combined: BookSearchResult[] = [];
  if (googleRes.status === 'fulfilled') combined.push(...googleRes.value);
  if (openLibRes.status === 'fulfilled') combined.push(...openLibRes.value);

  // Deduplicate by normalized title + author, keeping entries with cover images first
  const seen = new Map<string, BookSearchResult>();
  for (const item of combined) {
    const key = `${item.title.toLowerCase().replace(/[^a-z0-9]/g, '')}::${item.author
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')}`;
    const existing = seen.get(key);
    if (!existing) {
      seen.set(key, item);
    } else if (!existing.coverUrl && item.coverUrl) {
      seen.set(key, item);
    }
  }

  const deduped = Array.from(seen.values());
  deduped.sort((a, b) => Number(Boolean(b.coverUrl)) - Number(Boolean(a.coverUrl)));
  return deduped.slice(0, 10);
};
