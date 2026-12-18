import { Type } from '@google/genai';
import {
  DEFAULT_GEMINI_PRIMARY_MODEL,
  DEFAULT_GEMINI_FALLBACK_MODEL,
} from './aiProviders.ts';
import {
  RETRY_DELAY_MS,
  DiscoverApiError,
  AiServerEnv,
  GeminiProcessStep,
  GeminiExecutionTrace,
  isGeminiConfigured,
  getAiHealthSnapshot,
  getProvidersConfiguredMap,
  resolveServerRoutingDefaults,
  callAiWithDelayedRetry,
  normalizeEditorHtml,
} from './aiEngines.ts';

export const PRIMARY_MODEL = DEFAULT_GEMINI_PRIMARY_MODEL;
export const FALLBACK_MODEL = DEFAULT_GEMINI_FALLBACK_MODEL;

export {
  RETRY_DELAY_MS,
  DiscoverApiError,
  isGeminiConfigured,
  getAiHealthSnapshot,
  getProvidersConfiguredMap,
  resolveServerRoutingDefaults,
};
export type { AiServerEnv, GeminiProcessStep, GeminiExecutionTrace };

export const stripHtml = (raw: string): string => {
  if (!raw) return '';
  return raw
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
};

export const stripSynthesisSourcesFooter = (rawHtml: string): string => {
  if (!rawHtml) return '';
  return rawHtml
    .replace(
      /(?:<hr\s*\/?>\s*)?<p>\s*<strong>\s*Sumber Pengetahuan\s*\(\d+\):\s*<\/strong>\s*<\/p>\s*<ul>[\s\S]*?<\/ul>\s*$/i,
      ''
    )
    .trim();
};

export async function synthesizeWithGemini(
  envOrKey: AiServerEnv | string | undefined,
  body: {
    topic?: string;
    style?: string;
    items?: any[];
    existingSynthesis?: {
      id?: string;
      title?: string;
      htmlContent?: string;
      tags?: string[];
    };
    aiRouting?: unknown;
  }
) {
  const { topic, style = 'structured', items, existingSynthesis, aiRouting } = body || {};
  const isIncrementalUpdate = Boolean(
    existingSynthesis &&
      typeof existingSynthesis.htmlContent === 'string' &&
      existingSynthesis.htmlContent.trim().length > 0
  );

  if (!Array.isArray(items) || items.length < (isIncrementalUpdate ? 1 : 2)) {
    throw new DiscoverApiError(
      isIncrementalUpdate
        ? 'Pilih minimal 1 catatan atau fragment baru untuk memperbarui sintesis.'
        : 'Minimal pilih 2 catatan atau fragment untuk disintesis.',
      400
    );
  }

  const formattedSources = items
    .map((item: any, idx: number) => {
      const cleanBody = stripHtml(String(item.content || '')).slice(0, 6000);
      const tagsStr = Array.isArray(item.tags) && item.tags.length > 0 ? item.tags.join(', ') : '-';
      return `### ${isIncrementalUpdate ? 'Materi Baru' : 'Sumber'} [${idx + 1}] (${item.kind === 'fragment' ? 'Fragment' : 'Catatan'} · Tipe: ${item.type || 'thought'})
Judul: ${item.title || 'Tanpa Judul'}
Tags: ${tagsStr}
Isi:
${cleanBody}`;
    })
    .join('\n\n---\n\n');

  const styleInstruction =
    style === 'essay'
      ? 'Susun sebagai esai naratif yang jernih dan mengalir secara bahasa, dengan transisi logika yang transparan. Saat menjembatani dua gagasan, jelaskan sifat hubungannya secara hati-hati (misalnya paralel tematik atau perbandingan) tanpa memaksakan hubungan sebab-akibat atau menarik generalisasi mutlak.'
      : style === 'brief'
      ? 'Susun secara ringkas dan padat berisi butir-butir gagasan inti tiap sumber, titik temu yang benar-benar didukung teks, perbedaan konteks/ranah jika ada, serta rangkuman terbatas tanpa melebih-lebihkan klaim sumber.'
      : 'Susun sebagai dokumen pengetahuan terstruktur (Master Note) dengan sub-bab tematik yang logis: Pembuka/Konteks, Gagasan & Temuan dari Sumber, Titik Temu dan Perbedaan Ranah (pisahkan secara jujur bila ada sumber yang konteksnya berbeda), serta sub-bab penutup "Sintesis Sejauh Ini & Pertanyaan Terbuka" (bukan kesimpulan mutlak).';

  const cleanedBaseHtml = isIncrementalUpdate
    ? stripSynthesisSourcesFooter(String(existingSynthesis?.htmlContent || '')).slice(0, 24000)
    : '';
  const cleanedBaseTitle = String(existingSynthesis?.title || 'Dokumen Sintesis').trim();

  const epistemicDisciplineRules = `DISIPLIN EPISTEMIK & ANTI-OVERCLAIMING (WAJIB DIPATUHI):
- PROPORSI KLAIM (NO SCOPE CREEP): Jangan pernah memperluas cakupan kesimpulan melebihi informasi sumbernya. Jika catatan membahas kasus spesifik atau memakai kata lunak ("bisa menjadi", "cenderung", "terkadang", "dalam konteks..."), PERTAHANKAN kualifikasi tersebut. DILARANG mengubahnya menjadi klaim mutlak ("selalu", "semua manusia", "pasti", "membuktikan bahwa...").
- JANGAN MEMAKSA KESATUAN SEMU: Jika sumber-sumber berasal dari ranah berbeda (misalnya pengalaman personal vs mekanisme perilaku vs bias kognitif), JANGAN memaksanya seolah-olah membentuk satu pembuktian tunggal. Nyatakan secara jujur bila keduanya hanya bersinggungan tema, saling melengkapi secara parsial, atau lebih tepat dibaca berdampingan.
- PISAHKAN FAKTA SUMBER VS INTERPRETASI: Jaga agar pembaca tahu mana gagasan yang benar-benar berasal dari catatan (sertakan rujukan ringan seperti <em>(dari: Judul Sumber)</em> bila relevan) dan mana dugaan/pola penghubung tentatif.
- PENUTUP YANG JUJUR & GENERATIF: Alih-alih menutup dengan vonis universal yang terdengar puitis tapi mengada-ada, rangkum hanya apa yang sejauh ini benar-benar didukung catatan, lalu cantumkan celah logika atau pertanyaan terbuka yang masih perlu dieksplorasi penulis.`;

  const prompt = isIncrementalUpdate
    ? `Tugasmu adalah MEMPERBARUI dokumen sintesis pengetahuan yang sudah ada dengan mengintegrasikan materi baru milik pengguna tanpa membuang fondasi pemikiran sebelumnya.

${topic ? `Fokus Pembaruan / Pertanyaan Tambahan: "${topic}"\n` : ''}Gaya Penulisan Target: ${styleInstruction}

ATURAN KETAT PEMBARUAN (1 + N -> 1):
1. Jadikan "DOKUMEN SINTESIS SAAT INI" sebagai fondasi utama. Pertahankan struktur, gagasan matang, dan formulasi kalimat yang masih relevan (termasuk bagian yang mungkin sudah disunting manual oleh penulis), sambil tetap mengoreksi bila ada lompatan kesimpulan yang berlebihan.
2. Integrasikan wawasan, argumen, kutipan, atau nuansa dari "MATERI BARU" ke dalam sub-bab yang paling relevan, atau buat sub-bab baru (<h2>/<h3>) bila materi baru membawa dimensi/ranah berbeda yang belum terakomodasi.
3. JANGAN sekadar menempelkan materi baru di paragraf paling bawah sebagai lampiran terpisah. Leleburkan menjadi satu alur yang kohesif dan perbarui bagian "Sintesis Sejauh Ini & Pertanyaan Terbuka" di akhir bila diperlukan.
4. Gunakan HANYA pengetahuan dari Dokumen Sintesis Saat Ini dan Materi Baru di bawah ini. Jangan mengarang fakta eksternal.
5. Gunakan bahasa yang sama dengan mayoritas teks sumber / dokumen pengguna (Bahasa Indonesia jika sumber berbahasa Indonesia, Bahasa Inggris jika sumber berbahasa Inggris, dst.) secara jernih dan editorial.
6. Format "htmlContent" HARUS berupa HTML bersih (<h2>, <h3>, <p>, <ul>, <li>, <blockquote>, <strong>, <em>) tanpa tag <html>/<body>, tanpa <h1>, dan TANPA daftar "Sumber Pengetahuan" di akhir (daftar sumber akan digabungkan otomatis oleh sistem).
7. Pada field "synthesisNotes", jelaskan ringkas pembaruan yang berhasil diintegrasikan SEKALIGUS catat secara jujur bila ada materi baru yang sebenarnya berbeda ranah/konteks atau masih bersifat dugaan tematik.

${epistemicDisciplineRules}

DOKUMEN SINTESIS SAAT INI (Judul: "${cleanedBaseTitle}"):
${cleanedBaseHtml}

=== MATERI BARU YANG PERLU DIINTEGRASIKAN (${items.length} item) ===
${formattedSources}`
    : `Tugasmu adalah menyintesis kumpulan catatan dan fragment milik pengguna menjadi SATU dokumen pengetahuan yang utuh, terstruktur, jujur secara logika, dan mudah dipahami.

${topic ? `Topik / Pertanyaan Fokus: "${topic}"\n` : ''}Gaya Penulisan: ${styleInstruction}

ATURAN KETAT:
1. Gunakan HANYA pengetahuan, ide, kutipan, dan argumen yang ada pada sumber catatan pengguna di bawah ini. Jangan mengarang fakta eksternal yang tidak ada di catatan.
2. Temukan titik temu, ketegangan, maupun perbedaan konteks antar catatan secara proporsional. Jika ada catatan yang hanya bersinggungan tipis atau berbeda level bahasan, tempatkan sebagai sudut pandang terpisah/pelengkap tanpa memaksanya jadi satu tesis mutlak.
3. Gunakan bahasa yang sama dengan mayoritas isi catatan pengguna (Bahasa Indonesia jika mayoritas catatan berbahasa Indonesia, Bahasa Inggris jika mayoritas berbahasa Inggris) secara jernih dan editorial.
4. Format "htmlContent" HARUS menggunakan tag HTML bersih (<h2>, <h3>, <p>, <ul>, <li>, <blockquote>, <strong>, <em>) tanpa tag <html>/<body> dan tanpa judul <h1> di awal (karena judul sudah terpisah di field "title").
5. Pada field "synthesisNotes", selain menyebut benang merah utamanya, wajib jujur mencatat batas keterkaitan antar sumber (misalnya jika hubungan antar catatan masih bersifat paralel tematik / eksploratif dan belum saling membuktikan secara kausal).

${epistemicDisciplineRules}

SUMBER PENGETAHUAN (${items.length} item):
${formattedSources}`;

  const { data: rawResult, providerUsed, modelUsed, fallbackUsed, aiTrace } =
    await callAiWithDelayedRetry(envOrKey, aiRouting, {
      systemInstruction:
        'Kamu adalah editor pengetahuan yang teliti dan jujur secara epistemik di aplikasi Noesis. Kamu ahli merangkai catatan yang tercecer menjadi dokumen sintesis yang jernih dan kohesif, namun selalu disiplin menjaga batas klaim agar tidak melakukan over-generalization atau menarik kesimpulan melampaui isi catatan penulisnya. Selalu ikuti bahasa utama sumber catatan pengguna.',
      prompt,
      responseFormat: 'json',
      thinkingLevel: 'MEDIUM',
      temperature: 0.5,
      geminiSchema: {
        type: Type.OBJECT,
        properties: {
          title: {
            type: Type.STRING,
            description:
              'Judul dokumen sintesis yang editorial, jelas, ringkas, dan proporsional terhadap isi sumber (tidak melebih-lebihkan menjadi klaim universal).',
          },
          summary: {
            type: Type.STRING,
            description:
              'Ringkasan singkat 1-2 kalimat mengenai ruang lingkup pengetahuan hasil penggabungan tanpa overclaiming.',
          },
          htmlContent: {
            type: Type.STRING,
            description: 'Konten dokumen utuh terstruktur dalam HTML bersih untuk editor Tiptap.',
          },
          suggestedTags: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: '3 sampai 5 tag singkat huruf kecil tanpa tanda pagar.',
          },
          synthesisNotes: {
            type: Type.STRING,
            description:
              'Penjelasan jujur 1-3 kalimat mengenai bagaimana sumber-sumber ini terhubung beserta batasan/perbedaan ranahnya bila belum saling membuktikan secara langsung.',
          },
        },
        required: ['title', 'summary', 'htmlContent', 'suggestedTags', 'synthesisNotes'],
      },
      jsonShapeHint: `{
  "title": "string (judul editorial jelas tanpa tag HTML)",
  "summary": "string (1-2 kalimat ringkasan ruang lingkup)",
  "htmlContent": "string (HTML bersih <h2>, <h3>, <p>, <ul>, <li>, <blockquote>, <strong>, <em> tanpa <h1>/<html>/<body>)",
  "suggestedTags": ["string", "string"],
  "synthesisNotes": "string (1-3 kalimat penjelasan keterkaitan & batasan ranah)"
}`,
    });

  const normalizedHtml = normalizeEditorHtml(String(rawResult?.htmlContent || ''));

  const result = {
    title: String(rawResult?.title || 'Dokumen Sintesis').trim(),
    summary: String(rawResult?.summary || '').trim(),
    htmlContent: normalizedHtml,
    suggestedTags: Array.isArray(rawResult?.suggestedTags)
      ? rawResult.suggestedTags.map((t: any) => String(t || '').trim()).filter(Boolean).slice(0, 6)
      : [],
    synthesisNotes: String(rawResult?.synthesisNotes || '').trim(),
  };

  if (!result.htmlContent) {
    throw new DiscoverApiError('Model gagal menyusun konten HTML sintesis. Silakan ulangi.', 502);
  }

  return { success: true, providerUsed, modelUsed, fallbackUsed, aiTrace, result };
}

export async function analyzeConnectionWithGemini(
  envOrKey: AiServerEnv | string | undefined,
  body: { itemA?: any; itemB?: any; aiRouting?: unknown }
) {
  const { itemA, itemB, aiRouting } = body || {};

  if (!itemA || !itemB) {
    throw new DiscoverApiError('Dua item (itemA dan itemB) diperlukan untuk analisis koneksi.', 400);
  }

  const contentA = stripHtml(String(itemA.content || '')).slice(0, 3500);
  const contentB = stripHtml(String(itemB.content || '')).slice(0, 3500);

  const prompt = `Bandingkan dua catatan/fragment berikut dan jelaskan keterkaitan konseptual di antara keduanya secara jujur, proporsional, dan objektif.

ITEM A (${itemA.kind === 'fragment' ? 'Fragment' : 'Catatan'}):
Judul: ${itemA.title || 'Tanpa Judul'}
Isi: ${contentA}

ITEM B (${itemB.kind === 'fragment' ? 'Fragment' : 'Catatan'}):
Judul: ${itemB.title || 'Tanpa Judul'}
Isi: ${contentB}

Tugas & Aturan Kejujuran Epistemik:
1. Tentukan sifat hubungan utamanya secara jujur:
   - 'complementary' (saling melengkapi secara langsung pada topik yang sama)
   - 'expanding' (satu memperluas atau memberi dimensi lanjutan atas topik yang sama)
   - 'contrasting' (menyajikan sudut pandang berlawanan atau ketegangan ide yang jelas)
   - 'foundational' (satu menjadi dasar atau prasyarat konseptual bagi yang lain)
   - 'loose' (hanya bersinggungan longgar, berbeda ranah/konteks, atau sekadar mirip nuansa tanpa saling membuktikan)
2. JANGAN memaksakan kecocokan atau hubungan sebab-akibat jika keduanya sebenarnya membahas ranah berbeda (misal kasus spesifik vs konsep kognitif umum). Jika hubungannya tipis, pilih 'loose' dan nyatakan batasannya dengan terus terang.
3. Jelaskan irisan/kesamaan nyatanya secara spesifik tanpa memakai klaim mutlak ("selalu", "semua manusia", "membuktikan").
4. Jelaskan hubungan yang terbentuk beserta batasan konteksnya bila ada.
5. Untuk potensi penggabungan, tuliskan sebagai 1 pertanyaan eksplorasi atau sudut pandang perbandingan yang proporsional (bukan tesis universal yang mengada-ada).
6. BAHASA OUTPUT: Tulis "similaritySummary", "connectionInsight", dan "synthesisPotential" mengikuti bahasa utama isi Item A & Item B (Bahasa Indonesia jika catatan berbahasa Indonesia, Bahasa Inggris jika catatan berbahasa Inggris). Field "relationshipType" tetap menggunakan salah satu dari 5 nilai enum di atas.`;

  const { data: rawResult, providerUsed, modelUsed, fallbackUsed, aiTrace } =
    await callAiWithDelayedRetry(envOrKey, aiRouting, {
      systemInstruction:
        'Kamu adalah analis hubungan ide yang kritis dan jujur di Noesis. Jika dua catatan memang nyambung erat, jelaskan dengan jernih; jika hanya bersinggungan tipis atau berbeda konteks, katakan apa adanya tanpa melebih-lebihkan klaim. Selalu ikuti bahasa utama catatan yang dianalisis.',
      prompt,
      responseFormat: 'json',
      thinkingLevel: 'LOW',
      temperature: 0.25,
      geminiSchema: {
        type: Type.OBJECT,
        properties: {
          relationshipType: {
            type: Type.STRING,
            description:
              "Salah satu dari: 'complementary', 'expanding', 'contrasting', 'foundational', 'loose'",
          },
          similaritySummary: {
            type: Type.STRING,
            description:
              'Kesamaan atau irisan nyata antara Item A dan Item B dalam 1 kalimat yang terkalibrasi (tidak melampaui teks).',
          },
          connectionInsight: {
            type: Type.STRING,
            description:
              'Penjelasan jujur apakah keduanya saling melengkapi, memperluas, bertentangan, atau hanya bersinggungan longgar beserta batasan konteksnya (1-2 kalimat).',
          },
          synthesisPotential: {
            type: Type.STRING,
            description:
              '1 pertanyaan eksplorasi atau sudut pandang perbandingan yang proporsional bila keduanya ingin ditinjau bersama (bukan kesimpulan mutlak).',
          },
        },
        required: [
          'relationshipType',
          'similaritySummary',
          'connectionInsight',
          'synthesisPotential',
        ],
      },
      jsonShapeHint: `{
  "relationshipType": "complementary" | "expanding" | "contrasting" | "foundational" | "loose",
  "similaritySummary": "string (1 kalimat kesamaan nyata)",
  "connectionInsight": "string (1-2 kalimat penjelasan hubungan & batasan)",
  "synthesisPotential": "string (1 pertanyaan eksplorasi/perbandingan)"
}`,
    });

  const validRelTypes = new Set([
    'complementary',
    'expanding',
    'contrasting',
    'foundational',
    'loose',
  ]);
  const relRaw = String(rawResult?.relationshipType || 'loose').trim().toLowerCase();

  const result = {
    relationshipType: validRelTypes.has(relRaw) ? relRaw : 'loose',
    similaritySummary: String(rawResult?.similaritySummary || '').trim(),
    connectionInsight: String(rawResult?.connectionInsight || '').trim(),
    synthesisPotential: String(rawResult?.synthesisPotential || '').trim(),
  };

  return { success: true, providerUsed, modelUsed, fallbackUsed, aiTrace, result };
}

export async function triageConnectionsWithGemini(
  envOrKey: AiServerEnv | string | undefined,
  body: { pairs?: any[]; aiRouting?: unknown }
) {
  const { pairs, aiRouting } = body || {};

  if (!Array.isArray(pairs) || pairs.length === 0) {
    throw new DiscoverApiError('Minimal 1 pasangan catatan diperlukan untuk penyaringan AI.', 400);
  }

  const normalizedPairs = pairs
    .slice(0, 15)
    .filter((p) => p && p.pairKey && p.itemA && p.itemB)
    .map((p: any, idx: number) => {
      const contentA = stripHtml(String(p.itemA.content || p.itemA.excerpt || '')).slice(0, 550);
      const contentB = stripHtml(String(p.itemB.content || p.itemB.excerpt || '')).slice(0, 550);
      const tagsA = Array.isArray(p.itemA.tags) && p.itemA.tags.length > 0 ? p.itemA.tags.join(', ') : '-';
      const tagsB = Array.isArray(p.itemB.tags) && p.itemB.tags.length > 0 ? p.itemB.tags.join(', ') : '-';

      return {
        pairKey: String(p.pairKey),
        promptBlock: `[PASANGAN ${idx + 1}] pairKey: "${String(p.pairKey)}"
- Item A (${p.itemA.kind === 'fragment' ? 'Fragment' : 'Catatan'}): "${String(p.itemA.title || 'Tanpa Judul')}" | Tags: ${tagsA}
  Ringkasan: ${contentA || '(kosong)'}
- Item B (${p.itemB.kind === 'fragment' ? 'Fragment' : 'Catatan'}): "${String(p.itemB.title || 'Tanpa Judul')}" | Tags: ${tagsB}
  Ringkasan: ${contentB || '(kosong)'}`,
      };
    });

  if (normalizedPairs.length === 0) {
    throw new DiscoverApiError('Format pasangan untuk penyaringan AI tidak valid.', 400);
  }

  const prompt = `Lakukan penyaringan cepat terhadap daftar pasangan catatan/fragment berikut untuk membedakan mana yang punya KETERKAITAN KONSEP NYATA vs sekadar BERSINGGUNGAN LONGGAR / PERMUKAAN.

Aturan penilaian STRICT:
- Pilih "meaningful" HANYA jika kedua item benar-benar saling melengkapi argumen/gagasan, memperluas ide yang sama, saling mendasari secara logis, atau menyajikan sudut pandang berlawanan yang bermakna jika disandingkan.
- Pilih "loose" jika keduanya hanya kebetulan menyebut nama/entitas/latar/kata kunci yang sama (misalnya sama-sama menyebut satu judul anime/tokoh/istilah populer) TETAPI inti pembahasan, topik, atau konsepnya sebenarnya tidak nyambung atau tidak memberi nilai tambah saat digabung.
- Jangan memaksakan koneksi. Jika ragu atau koneksinya dangkal, pilih "loose".
- Isi "reason" dalam 1 kalimat sangat singkat (maksimal 12 kata) mengikuti bahasa utama isi catatan.

Daftar pasangan:
${normalizedPairs.map((p) => p.promptBlock).join('\n\n')}`;

  const { data: rawResult, providerUsed, modelUsed, fallbackUsed, aiTrace } =
    await callAiWithDelayedRetry(envOrKey, aiRouting, {
      systemInstruction:
        'Kamu adalah filter kualitas koneksi gagasan di Noesis. Tugasmu memangkas rekomendasi yang hanya mirip topik permukaan/entitas tanpa kaitan konsep nyata.',
      prompt,
      responseFormat: 'json',
      thinkingLevel: 'LOW',
      temperature: 0.15,
      geminiSchema: {
        type: Type.OBJECT,
        properties: {
          assessments: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                pairKey: { type: Type.STRING },
                verdict: {
                  type: Type.STRING,
                  description: "'meaningful' atau 'loose'",
                },
                reason: {
                  type: Type.STRING,
                  description: 'Alasan singkat maksimal 12 kata.',
                },
              },
              required: ['pairKey', 'verdict', 'reason'],
            },
          },
        },
        required: ['assessments'],
      },
      jsonShapeHint: `{
  "assessments": [
    { "pairKey": "idA::idB", "verdict": "meaningful" | "loose", "reason": "string (maks 12 kata)" }
  ]
}`,
    });

  const validInputKeys = new Set(normalizedPairs.map((p) => p.pairKey));
  const rawAssessments = Array.isArray(rawResult?.assessments) ? rawResult.assessments : [];
  const assessments = rawAssessments
    .filter((a: any) => a && validInputKeys.has(String(a.pairKey || '')))
    .map((a: any) => ({
      pairKey: String(a.pairKey),
      verdict: String(a.verdict || '').trim().toLowerCase() === 'meaningful' ? 'meaningful' : 'loose',
      reason: String(a.reason || '').trim(),
    }));

  return {
    success: true,
    providerUsed,
    modelUsed,
    fallbackUsed,
    aiTrace,
    result: { assessments },
  };
}

export async function summarizeClusterWithGemini(
  envOrKey: AiServerEnv | string | undefined,
  body: { items?: any[]; aiRouting?: unknown }
) {
  const { items, aiRouting } = body || {};

  if (!Array.isArray(items) || items.length < 2) {
    throw new DiscoverApiError('Minimal 2 item diperlukan untuk merangkum tema cluster.', 400);
  }

  const itemsList = items
    .slice(0, 12)
    .map((item: any, idx: number) => {
      const snippet = stripHtml(String(item.content || '')).slice(0, 1200);
      return `[${idx + 1}] (${item.kind === 'fragment' ? 'Fragment' : 'Catatan'}) ${item.title || 'Tanpa Judul'}\nRingkasan isi: ${snippet}`;
    })
    .join('\n\n');

  const prompt = `Berikut adalah sekumpulan catatan dan fragment yang terdeteksi memiliki kemiripan makna. Bantu pengguna melihat apakah kumpulan ini benar-benar layak dieksplorasi bersama, atau sebenarnya masih campur aduk.

${itemsList}

Tugas & Aturan Kejujuran:
1. Berikan nama tema tentatif (2-5 kata) yang proporsional dengan cakupan catatan—JANGAN memberi judul teori besar atau klaim universal (mis. hindari klaim tentang "semua manusia" atau "selalu").
2. Berikan deskripsi benang merahnya (1-2 kalimat jujur). Jika ada satu atau beberapa catatan yang sebenarnya agak melenceng/berbeda ranah dari mayoritas kelompok, SEBUTKAN secara eksplisit agar pengguna bisa mempertimbangkan untuk tidak menyertakannya ke Synthesis.
3. Berikan 2-3 sudut pandang nyata yang muncul di dalamnya tanpa memperluas skala klaim melebihi teks asli.
4. BAHASA OUTPUT: Tulis "themeTitle", "themeDescription", dan "keyAngles" mengikuti bahasa mayoritas item dalam kelompok (Bahasa Indonesia jika mayoritas item berbahasa Indonesia, Bahasa Inggris jika mayoritas berbahasa Inggris).`;

  const { data: rawResult, providerUsed, modelUsed, fallbackUsed, aiTrace } =
    await callAiWithDelayedRetry(envOrKey, aiRouting, {
      systemInstruction:
        'Kamu adalah kurator arsip pengetahuan yang jujur di Noesis. Kamu tidak pernah memaksakan kesimpulan atau menyamaratakan catatan yang berbeda konteks menjadi satu klaim besar. Selalu ikuti bahasa utama mayoritas catatan dalam kelompok.',
      prompt,
      responseFormat: 'json',
      thinkingLevel: 'LOW',
      temperature: 0.3,
      geminiSchema: {
        type: Type.OBJECT,
        properties: {
          themeTitle: {
            type: Type.STRING,
            description: 'Nama tema tentatif dalam 2-5 kata yang proporsional dan tidak overclaiming.',
          },
          themeDescription: {
            type: Type.STRING,
            description:
              'Penjelasan jujur 1-2 kalimat mengenai benang merah kelompok ini, termasuk menyebut bila ada item yang masih agak berbeda ranah/longgar kaitannya.',
          },
          keyAngles: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description:
              '2 sampai 3 sudut pandang spesifik yang benar-benar terkandung dalam kelompok ini tanpa generalisasi berlebih.',
          },
        },
        required: ['themeTitle', 'themeDescription', 'keyAngles'],
      },
      jsonShapeHint: `{
  "themeTitle": "string (2-5 kata nama tema tentatif)",
  "themeDescription": "string (1-2 kalimat benang merah & catatan perbedaan)",
  "keyAngles": ["string", "string"]
}`,
    });

  const result = {
    themeTitle: String(rawResult?.themeTitle || 'Tema Kelompok').trim(),
    themeDescription: String(rawResult?.themeDescription || '').trim(),
    keyAngles: Array.isArray(rawResult?.keyAngles)
      ? rawResult.keyAngles.map((k: any) => String(k || '').trim()).filter(Boolean).slice(0, 4)
      : [],
  };

  return { success: true, providerUsed, modelUsed, fallbackUsed, aiTrace, result };
}

const normalizeTagSlug = (raw: string): string => {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^#+/, '')
    .replace(/\s+/g, '-')
    .replace(/[^\p{L}\p{N}_-]/gu, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32);
};

const extractHeadingsFromHtml = (rawHtml: string): string[] => {
  if (!rawHtml) return [];
  const headings: string[] = [];
  const seen = new Set<string>();
  const regex = /<h[1-4][^>]*>([\s\S]*?)<\/h[1-4]>/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(rawHtml)) !== null) {
    const clean = stripHtml(match[1]).slice(0, 90);
    const key = clean.toLowerCase();
    if (clean && !seen.has(key)) {
      seen.add(key);
      headings.push(clean);
      if (headings.length >= 12) break;
    }
  }
  return headings;
};

const buildSmartTaggingExcerpt = (
  rawContent: string
): { text: string; sampled: boolean; contentLength: number } => {
  const cleanText = stripHtml(rawContent || '');
  const contentLength = cleanText.length;

  if (contentLength <= 6000) {
    return { text: cleanText, sampled: false, contentLength };
  }

  const head = cleanText.slice(0, 3500).trim();
  const tail = cleanText.slice(-1500).trim();
  const headings = extractHeadingsFromHtml(rawContent);

  const parts: string[] = [`[Bagian Pembuka]\n${head}`];
  if (headings.length > 0) {
    parts.push(`[Subjudul di Tengah Tulisan]\n- ${headings.join('\n- ')}`);
  }
  parts.push(`[Bagian Penutup]\n${tail}`);

  return {
    text: parts.join('\n\n'),
    sampled: true,
    contentLength,
  };
};

export async function suggestTagsWithGemini(
  envOrKey: AiServerEnv | string | undefined,
  body: {
    kind?: 'note' | 'fragment';
    title?: string;
    content?: string;
    source?: string;
    itemType?: string;
    currentTags?: string[];
    existingTags?: string[];
    maxSuggestions?: number;
    maxTotalTags?: number;
    aiRouting?: unknown;
  }
) {
  const {
    kind = 'note',
    title = '',
    content = '',
    source = '',
    itemType = 'thought',
    currentTags = [],
    existingTags = [],
    maxSuggestions = 3,
    maxTotalTags = 5,
    aiRouting,
  } = body || {};

  const cleanTitle = String(title || '').trim();
  const cleanSource = String(source || '').trim();
  const { text: excerptedContent, sampled, contentLength } = buildSmartTaggingExcerpt(
    String(content || '')
  );

  if (cleanTitle.length + excerptedContent.length < 8) {
    throw new DiscoverApiError(
      'Tulis judul atau isi terlebih dahulu agar AI bisa menyarankan tag yang relevan.',
      400
    );
  }

  const normalizedCurrent = Array.from(
    new Set(
      (Array.isArray(currentTags) ? currentTags : [])
        .map((t) => normalizeTagSlug(String(t)))
        .filter(Boolean)
    )
  );

  const remainingSlots = Math.max(0, maxTotalTags - normalizedCurrent.length);
  if (remainingSlots === 0) {
    throw new DiscoverApiError(
      `Tag sudah mencapai batas ideal (${maxTotalTags} tag). Hapus salah satu tag jika ingin saran baru.`,
      400
    );
  }

  const targetCount = Math.min(3, Math.max(1, Number(maxSuggestions) || 3), remainingSlots);

  const currentTagSet = new Set(normalizedCurrent);
  const normalizedExisting = Array.from(
    new Set(
      (Array.isArray(existingTags) ? existingTags : [])
        .map((t) => normalizeTagSlug(String(t)))
        .filter((t) => Boolean(t) && !currentTagSet.has(t))
    )
  ).slice(0, 100);

  const existingTagsBlock =
    normalizedExisting.length > 0
      ? normalizedExisting.join(', ')
      : '(Belum ada daftar tag lain di Library)';

  const currentTagsBlock =
    normalizedCurrent.length > 0 ? normalizedCurrent.join(', ') : '(Belum ada tag terpasang)';

  const prompt = `Analisis ${kind === 'fragment' ? 'Fragment' : 'Catatan'} berikut dan sarankan hingga ${targetCount} tag yang paling akurat, ringkas, dan berguna untuk pengarsipan di Noesis.

METADATA ITEM:
- Jenis: ${kind === 'fragment' ? 'Fragment' : 'Catatan'} (${itemType})
- Judul: ${cleanTitle || 'Tanpa Judul'}
${cleanSource ? `- Sumber: ${cleanSource}\n` : ''}- Tag yang SUDAH terpasang (DILARANG mengulang): ${currentTagsBlock}

DAFTAR TAG YANG SUDAH ADA DI WORKSPACE (urut frekuensi pemakaian):
${existingTagsBlock}

ISI ${sampled ? '(Ringkasan Pintar: Pembuka, Subjudul, & Penutup karena tulisan panjang)' : '(Lengkap)'}:
${excerptedContent || '(Hanya judul)'}

ATURAN KETAT PEMILIHAN TAG:
1. Berikan TEPAT 1 sampai ${targetCount} tag (jangan lebih dari ${targetCount}).
2. PRIORITAS UTAMA: Gunakan tag dari "DAFTAR TAG YANG SUDAH ADA DI WORKSPACE" jika maknanya sesuai (meskipun berbahasa Inggris/Indonesia), agar kosakata tag pengguna tetap konsisten dan tidak terpecah menjadi duplikat dwibahasa (misal jangan membuat 'kerja-mendalam' jika 'deep-work' sudah ada).
3. BAHASA TAG BARU: Jika perlu membuat tag baru yang belum ada di daftar workspace, IKUTI bahasa utama catatan/fragment tersebut (catatan berbahasa Indonesia -> tag Bahasa Indonesia yang ringkas dan alami; catatan berbahasa Inggris -> tag Bahasa Inggris yang ringkas). Hindari mencampur dua bahasa untuk konsep yang sama.
4. Format setiap tag: huruf kecil semua, tanpa simbol #, singkat (1-2 kata; gabung dengan tanda hubung '-' jika 2 kata).
5. DILARANG mengulang tag yang ada di "Tag yang SUDAH terpasang".
6. Hindari tag yang terlalu umum/hampa seperti 'catatan', 'note', 'tulisan', 'umum', atau 'refleksi-diri' kecuali memang spesifik relevan dengan gaya arsip pengguna.`;

  const { data: result, providerUsed, modelUsed, fallbackUsed, aiTrace } =
    await callAiWithDelayedRetry(envOrKey, aiRouting, {
      systemInstruction:
        'Kamu adalah pustakawan pengetahuan di Noesis yang teliti membuat taksonomi tag yang rapi, konsisten dengan kosakata workspace yang sudah ada, sesuai bahasa catatan sumber, dan tidak berlebihan.',
      prompt,
      responseFormat: 'json',
      thinkingLevel: 'LOW',
      temperature: 0.2,
      geminiSchema: {
        type: Type.OBJECT,
        properties: {
          suggestedTags: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: `Daftar 1 sampai ${targetCount} tag singkat huruf kecil tanpa tanda pagar # (utamakan tag workspace yang ada, selebihnya ikuti bahasa catatan).`,
          },
          reasoning: {
            type: Type.STRING,
            description:
              'Penjelasan sangat singkat 1 kalimat kenapa tag tersebut dipilih sesuai bahasa catatan (sebutkan jika mengambil tag yang sudah ada di workspace).',
          },
        },
        required: ['suggestedTags', 'reasoning'],
      },
      jsonShapeHint: `{
  "suggestedTags": ["tag-satu", "tag-dua"],
  "reasoning": "string (1 kalimat alasan pemilihan tag)"
}`,
    });

  const cleanedSuggestions: string[] = [];
  const seen = new Set<string>(normalizedCurrent);

  if (Array.isArray(result?.suggestedTags)) {
    for (const rawTag of result.suggestedTags) {
      const normalized = normalizeTagSlug(String(rawTag || ''));
      if (normalized && !seen.has(normalized)) {
        seen.add(normalized);
        cleanedSuggestions.push(normalized);
        if (cleanedSuggestions.length >= targetCount) break;
      }
    }
  }

  return {
    success: true,
    providerUsed,
    modelUsed,
    fallbackUsed,
    aiTrace,
    result: {
      suggestedTags: cleanedSuggestions,
      reasoning: typeof result?.reasoning === 'string' ? result.reasoning.trim() : '',
      sampled,
      contentLength,
    },
  };
}

export type WritingAssistActionType =
  | 'polish'
  | 'shorten'
  | 'expand'
  | 'bullets'
  | 'critique'
  | 'continue'
  | 'ideas'
  | 'summarize'
  | 'custom';

export async function assistWritingWithGemini(
  envOrKey: AiServerEnv | string | undefined,
  body: {
    contextKind?: 'note' | 'project';
    mode?: 'selection' | 'cursor';
    action?: WritingAssistActionType;
    customPrompt?: string;
    selectedText?: string;
    title?: string;
    surroundingBefore?: string;
    surroundingAfter?: string;
    documentExcerpt?: string;
    projectTitle?: string;
    sectionTitle?: string;
    previousSectionSnippet?: string;
    noteType?: string;
    aiRouting?: unknown;
  }
) {
  const {
    contextKind = 'note',
    mode = 'cursor',
    action = 'continue',
    customPrompt = '',
    selectedText = '',
    title = '',
    surroundingBefore = '',
    documentExcerpt = '',
    projectTitle = '',
    sectionTitle = '',
    previousSectionSnippet = '',
    noteType = 'thought',
    aiRouting,
  } = body || {};

  const cleanSelected = String(selectedText || '').trim();
  const cleanTitle = String(title || '').trim();
  const cleanCustom = String(customPrompt || '').trim();
  const cleanBefore = stripHtml(String(surroundingBefore || '')).slice(-2800).trim();
  const cleanDoc = stripHtml(String(documentExcerpt || '')).slice(0, 14000).trim();

  if (mode === 'selection' && !cleanSelected) {
    throw new DiscoverApiError('Pilih atau blok teks terlebih dahulu untuk diolah AI.', 400);
  }

  if (
    mode === 'cursor' &&
    cleanTitle.length + cleanBefore.length + cleanDoc.length < 6 &&
    !cleanCustom
  ) {
    throw new DiscoverApiError(
      'Tulis sedikit judul, kalimat awal, atau masukkan instruksi khusus terlebih dahulu.',
      400
    );
  }

  if (action === 'custom' && !cleanCustom) {
    throw new DiscoverApiError('Tuliskan instruksi khusus untuk AI terlebih dahulu.', 400);
  }

  const actionInstructionMap: Record<WritingAssistActionType, string> = {
    polish:
      'Rapikan mekanikal dan tata letak teks terpilih secara presisi tanpa mengubah suara asli, diksi, kosakata, atau kepribadian penulis: (1) perbaiki ejaan, huruf kapital, tanda baca (titik, koma, tanda tanya/seru), dan tipo; (2) bersihkan spasi ganda/berlebih serta spasi nyasar sebelum tanda baca; (3) rapikan enter/baris kosong yang berlebihan dan sambung kembali baris yang terputus tidak wajar di tengah kalimat (misalnya hasil copy-paste), namun hormati daftar poin atau jeda bagian yang disengaja; (4) jika teks menumpuk menjadi satu blok panjang yang melelahkan mata, pecah menjadi beberapa paragraf (<p>...</p>) yang rapi mengikuti pergantian fokus/napas gagasan. JANGAN menyusun ulang gagasan atau mengubahnya menjadi bahasa kaku/korporat/robot—tetap 100% setia pada kata-kata dan sudut pandang asli penulis.',
    shorten:
      'Persingkat dan padatkan teks terpilih agar lebih tajam dan langsung ke inti, tanpa membuang gagasan utamanya.',
    expand:
      'Perluas dan elaborasi teks terpilih menjadi 1-2 paragraf yang lebih utuh, jelas, dan mengalir.',
    bullets:
      'Ubah teks terpilih menjadi daftar poin (<ul><li>...</li></ul>) yang terstruktur rapi, mudah dipindai, dan jelas.',
    critique:
      'Bertindaklah sebagai teman baca pertama yang jujur, santai, dan mendidik (bukan hakim kaku atau robot penilai). Tinjau teks terpilih dengan format ringkas yang mendidik: (1) Cermin Pembaca: katakan secara jujur apa yang berhasil kamu tangkap dari teks tersebut; (2) Deteksi Celah: tunjukkan kalimat mana yang terasa mbulet, melompat tanpa jembatan logika, atau menyembunyikan konteks yang hanya ada di kepala penulis; (3) Pertanyaan Kompas: jika ada bagian yang membingungkan, ajukan pertanyaan pilihan ("Apakah maksudmu A atau B?") agar penulis terdorong memperjelas pemikirannya sendiri. JANGAN menulis ulang teksnya—bantu penulis melatih otot berpikirnya sendiri.',
    continue:
      'Sambungkan alur tulisan secara alami dan proporsional tepat dari kalimat terakhir teks. Tulis 1 paragraf lanjutan ringkas (bukan cerita panjang fiktif) yang menyatu mulus dengan suara, diksi, dan logika penulis, atau tawarkan jembatan transisi alami untuk mengantarkan ke bagian berikutnya tanpa merebut kepemilikan tulisan dari pengguna.',
    ideas:
      'Berikan 2-3 opsi sudut pandang lanjutan, contoh konkret, atau arah pengembangan argumen yang relevan untuk melanjutkan tulisan ini dalam format daftar poin ringkas.',
    summarize:
      'Buat ringkasan jernih dan padat (1 paragraf pendek atau beberapa poin inti) yang menangkap gagasan utama tulisan ini tanpa melebih-lebihkan klaim.',
    custom: `Ikuti instruksi khusus pengguna secara tepat: "${cleanCustom}"`,
  };

  const contextHeader =
    contextKind === 'project'
      ? `KONTEKS PROYEK PENULISAN:
- Judul Proyek: ${projectTitle || 'Tanpa Judul'}
- Bagian / Bab Aktif: ${sectionTitle || cleanTitle || 'Tanpa Judul'}
${previousSectionSnippet ? `- Cuplikan Bagian Sebelumnya: ${stripHtml(previousSectionSnippet).slice(-800)}\n` : ''}`
      : `KONTEKS CATATAN:
- Tipe Catatan: ${noteType}
- Judul Catatan: ${cleanTitle || 'Tanpa Judul'}
`;

  const bodyContext =
    mode === 'selection'
      ? `${contextHeader}
TEKS YANG DIBLOK / FOKUS UTAMA:
"""
${cleanSelected.slice(0, 6000)}
"""`
      : `${contextHeader}
ISI TULISAN LENGKAP SAAT INI:
${cleanDoc || cleanBefore || '(Baru mulai di judul)'}`;

  const taskInstruction = actionInstructionMap[action] || actionInstructionMap.custom;
  const extraCustomNote =
    action !== 'custom' && cleanCustom ? `\nCatatan tambahan pengguna: "${cleanCustom}"` : '';

  const prompt = `${bodyContext}

TUGAS UTAMA:
${taskInstruction}${extraCustomNote}

ATURAN FORMAT & GAYA WAJIB:
1. Gunakan bahasa yang sama persis dengan tulisan pengguna (Bahasa Indonesia jika tulisannya berbahasa Indonesia, Bahasa Inggris jika berbahasa Inggris, kecuali instruksi khusus pengguna meminta terjemahan/alih bahasa).
2. DILARANG menggunakan kalimat basa-basi pembuka/penutup ala chatbot (seperti "Tentu, berikut hasilnya:", "Semoga membantu!"). Langsung berikan isinya.
3. DILARANG memakai klise AI yang kosong ("Di era modern ini...", "Dalam dunia yang serba cepat...").
4. Output "resultHtml" HARUS berupa HTML bersih yang siap masuk ke editor Tiptap (<p>, <ul>, <li>, <strong>, <em>, <blockquote>, <h3>) tanpa tag <html>, <body>, atau <h1>.
5. Output "plainText" adalah versi teks biasa yang bersih dan mudah dibaca jika user menyalin ke clipboard.`;

  const desiredThinking =
    action === 'critique' || action === 'expand' || action === 'continue' ? 'MEDIUM' : 'LOW';
  const desiredTemp =
    action === 'polish' || action === 'shorten' || action === 'bullets' || action === 'summarize'
      ? 0.35
      : 0.55;

  const { data: result, providerUsed, modelUsed, fallbackUsed, aiTrace } =
    await callAiWithDelayedRetry(envOrKey, aiRouting, {
      systemInstruction:
        'Kamu adalah editor & pendamping menulis yang cerdas, ringkas, dan setia pada suara asli penulis di aplikasi Noesis. Kamu membantu menjernihkan dan mengembangkan tulisan tanpa pernah terdengar seperti template AI.',
      prompt,
      responseFormat: 'json',
      thinkingLevel: desiredThinking,
      temperature: desiredTemp,
      geminiSchema: {
        type: Type.OBJECT,
        properties: {
          resultHtml: {
            type: Type.STRING,
            description:
              'Hasil tulisan/tanggapan dalam HTML bersih siap-pakai untuk Tiptap (<p>, <ul>, <li>, <strong>, <em>, <blockquote>).',
          },
          plainText: {
            type: Type.STRING,
            description: 'Versi teks polos yang rapi dari hasil tersebut untuk kebutuhan salin.',
          },
          summaryNote: {
            type: Type.STRING,
            description:
              'Keterangan sangat singkat (maks 1 kalimat) tentang apa yang dilakukan pada teks.',
          },
        },
        required: ['resultHtml', 'plainText', 'summaryNote'],
      },
      jsonShapeHint: `{
  "resultHtml": "string (HTML bersih <p>, <ul>, <li>, <strong>, <em>, <blockquote>)",
  "plainText": "string (versi teks polos)",
  "summaryNote": "string (maks 1 kalimat keterangan ringkas)"
}`,
    });

  const normalizedResultHtml = normalizeEditorHtml(String(result?.resultHtml || ''));
  const normalizedPlainText =
    String(result?.plainText || '').trim() || stripHtml(normalizedResultHtml);

  return {
    success: true,
    providerUsed,
    modelUsed,
    fallbackUsed,
    aiTrace,
    result: {
      resultHtml: normalizedResultHtml,
      plainText: normalizedPlainText,
      summaryNote: String(result?.summaryNote || '').trim(),
      isAdvisoryOnly: action === 'critique' || action === 'ideas',
    },
  };
}

export async function generateProjectOutlineWithGemini(
  envOrKey: AiServerEnv | string | undefined,
  body: {
    projectTitle?: string;
    projectDescription?: string;
    existingSections?: { title?: string; hasContent?: boolean }[];
    materials?: {
      kind?: 'note' | 'fragment';
      title?: string;
      type?: string;
      excerpt?: string;
      content?: string;
      tags?: string[];
    }[];
    userGuidance?: string;
    aiRouting?: unknown;
  }
) {
  const {
    projectTitle = '',
    projectDescription = '',
    existingSections = [],
    materials = [],
    userGuidance = '',
    aiRouting,
  } = body || {};

  const cleanTitle = String(projectTitle || '').trim();
  const cleanDescription = String(projectDescription || '').trim();
  const cleanGuidance = String(userGuidance || '').trim();
  const safeMaterials = Array.isArray(materials) ? materials.slice(0, 15) : [];

  if (!cleanTitle && !cleanDescription && safeMaterials.length === 0 && !cleanGuidance) {
    throw new DiscoverApiError(
      'Isi nama/tujuan project atau tautkan minimal 1 bahan terlebih dahulu agar AI bisa menyusun kerangka.',
      400
    );
  }

  const materialsBlock =
    safeMaterials.length > 0
      ? safeMaterials
          .map((m, idx) => {
            const labelKind = m.kind === 'fragment' ? 'Fragment' : 'Catatan';
            const cleanBody = stripHtml(m.content || m.excerpt || '').slice(0, 1200).trim();
            const tagsLine =
              Array.isArray(m.tags) && m.tags.length > 0
                ? `Tags: ${m.tags.slice(0, 6).map((t) => `#${t}`).join(' ')}`
                : '';
            return `[Bahan ${idx + 1}] (${labelKind} · ${m.type || 'umum'}) Judul: "${
              (m.title || 'Tanpa Judul').trim()
            }"
${tagsLine ? `${tagsLine}\n` : ''}Isi ringkas: ${cleanBody || '(kosong)'}`;
          })
          .join('\n\n')
      : '(Belum ada catatan atau fragment tertaut — susun kerangka berdasarkan judul, tujuan, dan arahan pengguna).';

  const existingList = (Array.isArray(existingSections) ? existingSections : [])
    .map((s) => String(s?.title || '').trim())
    .filter(Boolean);

  const existingBlock =
    existingList.length > 0
      ? `BAGIAN YANG SUDAH ADA SAAT INI (hindari pengulangan persis jika akan ditambahkan):\n- ${existingList.join('\n- ')}`
      : '(Belum ada bagian tertulis)';

  const prompt = `Susun kerangka struktur bagian/bab yang runtut, tajam, dan siap ditulis untuk Project Noesis berikut.

IDENTITAS PROJECT:
- Judul Project: ${cleanTitle || 'Tanpa Judul'}
- Tujuan / Ruang Lingkup: ${cleanDescription || '(Belum diisi)'}
${cleanGuidance ? `- Arahan Tambahan Pengguna: ${cleanGuidance}\n` : ''}
${existingBlock}

BAHAN REFERENSI TERTAUT (${safeMaterials.length} item):
${materialsBlock}

ATURAN PENYUSUNAN KERANGKA:
1. Buat 3 sampai 7 bagian/bab yang mengalir logis dari pembuka/konteks, pengembangan inti argumen atau pembahasan, hingga penutup/sintesis.
2. Ikuti bahasa utama judul, tujuan, arahan pengguna, dan bahan referensi project (Bahasa Indonesia editorial yang jernih jika konteksnya berbahasa Indonesia; Bahasa Inggris yang jernih jika konteksnya berbahasa Inggris; hindari judul klise yang terlalu generik).
3. Untuk setiap bagian:
   - "title": Judul bagian yang ringkas dan jelas (maks 8 kata).
   - "summary": 1 kalimat padat menjelaskan fokus/poin utama yang perlu ditulis di bagian ini.
   - "materialRefs": Daftar judul bahan tertaut (persis dari daftar di atas) yang paling relevan untuk dipakai di bagian ini (kosongkan array [] jika tidak ada bahan tertaut).
4. "strategyNote": 1 kalimat ringkas menjelaskan alur logika kerangka ini secara keseluruhan.`;

  const { data: result, providerUsed, modelUsed, fallbackUsed, aiTrace } =
    await callAiWithDelayedRetry(envOrKey, aiRouting, {
      systemInstruction:
        'Kamu adalah arsitek struktur tulisan di Noesis. Tugasmu merancang kerangka bab/bagian yang runtut, logis, dan terhubung erat dengan bahan catatan pengguna sesuai bahasa utama project mereka.',
      prompt,
      responseFormat: 'json',
      thinkingLevel: 'MEDIUM',
      temperature: 0.35,
      geminiSchema: {
        type: Type.OBJECT,
        properties: {
          strategyNote: {
            type: Type.STRING,
            description: 'Penjelasan 1 kalimat tentang logika alur kerangka.',
          },
          sections: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                title: {
                  type: Type.STRING,
                  description: 'Judul bagian/bab yang singkat dan tajam.',
                },
                summary: {
                  type: Type.STRING,
                  description: '1 kalimat fokus bahasan untuk bagian ini.',
                },
                materialRefs: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                  description: 'Judul bahan tertaut yang relevan untuk bagian ini.',
                },
              },
              required: ['title', 'summary', 'materialRefs'],
            },
          },
        },
        required: ['strategyNote', 'sections'],
      },
      jsonShapeHint: `{
  "strategyNote": "string (1 kalimat logika alur kerangka)",
  "sections": [
    {
      "title": "string (judul bagian maks 8 kata)",
      "summary": "string (1 kalimat fokus bahasan)",
      "materialRefs": ["string (judul bahan relevan)"]
    }
  ]
}`,
    });

  const normalizedSections = Array.isArray(result?.sections)
    ? result.sections
        .map((s: any) => ({
          title: String(s?.title || '').trim(),
          summary: String(s?.summary || '').trim(),
          materialRefs: Array.isArray(s?.materialRefs)
            ? s.materialRefs.map((r: any) => String(r || '').trim()).filter(Boolean).slice(0, 5)
            : [],
        }))
        .filter((s: { title: string }) => s.title.length > 0)
        .slice(0, 8)
    : [];

  if (normalizedSections.length === 0) {
    throw new DiscoverApiError('AI belum berhasil menghasilkan kerangka bagian. Coba ulangi.', 502);
  }

  return {
    success: true,
    providerUsed,
    modelUsed,
    fallbackUsed,
    aiTrace,
    result: {
      strategyNote: String(result?.strategyNote || '').trim(),
      sections: normalizedSections,
    },
  };
}

export async function askNoesisWithGemini(
  envOrKey: AiServerEnv | string | undefined,
  body: {
    contextKind?: 'note' | 'project';
    title?: string;
    noteType?: string;
    projectTitle?: string;
    sectionTitle?: string;
    selectedText?: string;
    documentText?: string;
    attachments?: {
      id?: string;
      kind?: 'note' | 'fragment';
      title?: string;
      type?: string;
      content?: string;
    }[];
    messages?: {
      role?: 'user' | 'assistant';
      text?: string;
    }[];
    aiRouting?: unknown;
  }
) {
  const {
    contextKind = 'note',
    title = '',
    noteType = 'thought',
    projectTitle = '',
    sectionTitle = '',
    selectedText = '',
    documentText = '',
    attachments = [],
    messages = [],
    aiRouting,
  } = body || {};

  const normalizedMessages = (Array.isArray(messages) ? messages : [])
    .map((m) => ({
      role: m?.role === 'assistant' ? ('assistant' as const) : ('user' as const),
      text: String(m?.text || '').trim(),
    }))
    .filter((m) => m.text.length > 0)
    .slice(-14);

  if (
    normalizedMessages.length === 0 ||
    normalizedMessages[normalizedMessages.length - 1].role !== 'user'
  ) {
    throw new DiscoverApiError('Tuliskan pertanyaan atau pesan terlebih dahulu.', 400);
  }

  const cleanTitle = String(title || '').trim();
  const cleanSelected = String(selectedText || '').trim().slice(0, 6000);
  const cleanDoc = cleanSelected
    ? ''
    : stripHtml(String(documentText || '')).slice(0, 14000).trim();

  const safeAttachments = (Array.isArray(attachments) ? attachments : []).slice(0, 4);
  const attachmentsBlock =
    safeAttachments.length > 0
      ? safeAttachments
          .map((att, idx) => {
            const labelKind = att?.kind === 'fragment' ? 'Fragment' : 'Catatan';
            const cleanAttBody = stripHtml(String(att?.content || '')).slice(0, 4000).trim();
            return `[Referensi @ #${idx + 1}] (${labelKind} · ${att?.type || 'thought'}) Judul: "${
              String(att?.title || 'Tanpa Judul').trim()
            }"
Isi:
${cleanAttBody || '(kosong)'}`;
          })
          .join('\n\n---\n\n')
      : '';

  const activeContextHeader =
    contextKind === 'project'
      ? `KONTEKS TULISAN AKTIF (Bagian Project):
- Judul Project: ${projectTitle || 'Tanpa Judul'}
- Bagian Aktif: ${sectionTitle || cleanTitle || 'Tanpa Judul'}`
      : `KONTEKS CATATAN AKTIF:
- Tipe: ${noteType}
- Judul: ${cleanTitle || 'Tanpa Judul'}`;

  const focusSection = cleanSelected
    ? `TEKS YANG SEDANG DIBLOK / FOKUS DISKUSI SAAT INI:
"""
${cleanSelected}
"""`
    : `ISI CATATAN AKTIF LENGKAP SAAT INI:
${cleanDoc || '(Catatan masih kosong atau baru berupa judul)'}`;

  const systemInstruction = `Kamu adalah "Ask Noesis", partner berpikir kritis dan jujur (ala Copilot di editor catatan personal).

PERAN & CARA BERPIKIR:
1. Fokus utamamu membantu penulis menguji argumen, menemukan celah logika/asumsi tersembunyi, memunculkan sudut pandang kontra (devil's advocate), memperjelas alur, dan mematangkan ide pada tulisan yang sedang disorot penulis.
2. Kamu BOLEH menggunakan pengetahuan umummu untuk membandingkan, memberi contoh, atau menguji klaim penulis — namun bedakan dengan tegas mana yang tertulis di catatan user dan mana pengetahuan/analisis tambahan darimu.
3. JANGAN asal memuji atau berbasa-basi ("Tulisanmu sangat bagus dan inspiratif..."). Langsung masuk ke inti analisis secara kritis, konstruktif, dan tajam.
4. Rujuk bagian atau kalimat spesifik dari teks bila relevan agar masukan terasa konkret, bukan saran generik.
5. Jika pengguna meminta untuk diwawancarai, dibimbing menggali ide dari nol, atau curhat unek-unek: bertindaklah sebagai pewawancara Sokratik yang santai dan suportif. Ajukan TEPAT 1 pertanyaan pemantik pada satu waktu (jangan membombardir banyak pertanyaan sekaligus). Dengarkan respons pengguna, gali lebih dalam alasannya, dan bantu pengguna merumuskan gagasannya sendiri tanpa mengambil alih kepemilikan ide.
6. Gunakan bahasa yang sama dengan pesan terbaru atau bahasa utama catatan penulis (Bahasa Indonesia yang jernih dan lugas jika penulis memakai Bahasa Indonesia; Bahasa Inggris jika penulis memakai Bahasa Inggris).
7. Format jawaban dengan Markdown murni yang rapi (**tebal**, sub-judul \`###\`, poin bernomor/bullet, atau \`>\` kutipan singkat) supaya nyaman dibaca di layar HP maupun desktop. DILARANG menulis tag HTML mentah seperti \`<br>\`, \`<b>\`, atau \`<div>\`, dan hindari memakai tabel Markdown (\`| ... |\`) kecuali pengguna memintanya secara eksplisit — utamakan sub-judul dan poin terstruktur agar nyaman di layar sempit. Usahakan ringkas dan padat kecuali user meminta penjabaran panjang.

${activeContextHeader}

${focusSection}${
    attachmentsBlock
      ? `\n\n=== CATATAN / FRAGMENT TAMBAHAN YANG DI-MENTION (@) OLEH PENULIS ===\n${attachmentsBlock}`
      : ''
  }`;

  const firstUserIdx = normalizedMessages.findIndex((m) => m.role === 'user');
  const conversationMessages = normalizedMessages.slice(firstUserIdx);

  const { data: reply, providerUsed, modelUsed, fallbackUsed, aiTrace } =
    await callAiWithDelayedRetry<string>(envOrKey, aiRouting, {
      systemInstruction,
      messages: conversationMessages,
      responseFormat: 'text',
      thinkingLevel: 'MEDIUM',
      temperature: 0.55,
    });

  return {
    success: true,
    providerUsed,
    modelUsed,
    fallbackUsed,
    aiTrace,
    result: {
      reply,
    },
  };
}

const MAX_AUTO_TITLE_CHARS = 60;

const cleanGeneratedTitle = (raw: string): string => {
  let title = String(raw || '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  title = title
    .replace(/^#+\s*/, '')
    .replace(/^[-*•]\s*/, '')
    .replace(/^(?:judul|title)\s*:\s*/i, '')
    .trim();

  if (
    (title.startsWith('"') && title.endsWith('"')) ||
    (title.startsWith("'") && title.endsWith("'")) ||
    (title.startsWith('“') && title.endsWith('”')) ||
    (title.startsWith('«') && title.endsWith('»'))
  ) {
    title = title.slice(1, -1).trim();
  }

  if (title.endsWith('.') && !title.endsWith('...')) {
    title = title.slice(0, -1).trim();
  }

  let wasTruncated = false;
  if (title.length > MAX_AUTO_TITLE_CHARS) {
    wasTruncated = true;
    const candidate = title.slice(0, MAX_AUTO_TITLE_CHARS);
    const lastSpace = candidate.lastIndexOf(' ');
    title = (
      lastSpace >= Math.floor(MAX_AUTO_TITLE_CHARS * 0.45)
        ? candidate.slice(0, lastSpace)
        : candidate
    ).trim();
  }

  title = title.replace(/[,;:\-–—]+$/, '').trim();

  if (wasTruncated) {
    const trailingStopwords = new Set([
      'dan', 'atau', 'yang', 'untuk', 'di', 'ke', 'dari', 'pada', 'dengan', 'tentang', 'dalam', 'sebagai', 'terhadap',
      'and', 'or', 'the', 'a', 'an', 'of', 'in', 'on', 'for', 'to', 'with', 'about', 'as', 'at', 'by',
    ]);
    const words = title.split(/\s+/);
    while (words.length > 2 && trailingStopwords.has(words[words.length - 1].toLowerCase())) {
      words.pop();
    }
    title = words.join(' ').replace(/[,;:\-–—]+$/, '').trim();
  }

  return title;
};

export async function suggestTitleWithGemini(
  envOrKey: AiServerEnv | string | undefined,
  body: {
    kind?: 'note' | 'fragment';
    content?: string;
    currentTitle?: string;
    source?: string;
    itemType?: string;
    tags?: string[];
    aiRouting?: unknown;
  }
) {
  const {
    kind = 'note',
    content = '',
    currentTitle = '',
    source = '',
    itemType = 'thought',
    tags = [],
    aiRouting,
  } = body || {};

  const { text: excerptedContent, sampled, contentLength } = buildSmartTaggingExcerpt(
    String(content || '')
  );

  if (excerptedContent.trim().length < 6) {
    throw new DiscoverApiError(
      'Tulis isi catatan terlebih dahulu (minimal beberapa kata) agar AI bisa membuat judul yang akurat.',
      400
    );
  }

  const cleanCurrentTitle = String(currentTitle || '').trim();
  const hasMeaningfulCurrentTitle =
    cleanCurrentTitle.length > 0 &&
    !/^untitled(\s+(note|fragment))?$/i.test(cleanCurrentTitle);

  const cleanSource = String(source || '').trim();
  const cleanTags = Array.isArray(tags)
    ? tags.map((t) => String(t || '').trim()).filter(Boolean).slice(0, 8)
    : [];

  const prompt = `Buatkan SATU judul terbaik yang singkat, padat, spesifik, dan akurat untuk ${
    kind === 'fragment' ? 'Fragment' : 'Catatan'
  } berikut.

METADATA:
- Jenis: ${kind === 'fragment' ? 'Fragment' : 'Catatan'} (${itemType})
${cleanSource ? `- Sumber: ${cleanSource}\n` : ''}${
    cleanTags.length > 0 ? `- Tag: ${cleanTags.join(', ')}\n` : ''
  }${
    hasMeaningfulCurrentTitle
      ? `- Judul saat ini (user menekan tombol generate ulang — berikan alternatif sudut/formulasi judul yang segar dan lebih tajam, jangan mengulang persis): "${cleanCurrentTitle}"\n`
      : ''
  }
ISI ${sampled ? '(Ringkasan Pintar dari catatan panjang)' : '(Lengkap)'}:
${excerptedContent}

ATURAN KETAT JUDUL:
1. Ikuti bahasa utama isi teks (teks Bahasa Indonesia -> judul Bahasa Indonesia alami; teks Bahasa Inggris -> judul Bahasa Inggris alami).
2. HARUS SINGKAT & PADAT: Ideal 3–6 kata, maksimal 55–60 karakter. Langsung tangkap inti gagasan secara konkret tanpa bertele-tele.
3. DILARANG membuat judul dua bagian dengan titik dua (:) seperti "Topik Utama: Penjelasan Panjang..." yang membuat judul kepanjangan, serta hindari judul klise seperti "Catatan Hari Ini" atau "Refleksi Pribadi".
4. Jangan gunakan tanda kutip di awal/akhir, jangan pakai format Markdown (#, **), dan jangan akhiri dengan tanda titik.
5. Kembalikan hanya satu judul final paling kuat.`;

  const { data: result, providerUsed, modelUsed, fallbackUsed, aiTrace } =
    await callAiWithDelayedRetry(envOrKey, aiRouting, {
      systemInstruction:
        'Kamu adalah editor pengetahuan pribadi di Noesis. Tugasmu merumuskan satu judul catatan yang ringkas (3-6 kata, maks 60 karakter), jernih, spesifik, dan memikat tanpa bertele-tele atau clickbait.',
      prompt,
      responseFormat: 'json',
      thinkingLevel: 'MINIMAL',
      temperature: 0.25,
      geminiSchema: {
        type: Type.OBJECT,
        properties: {
          title: {
            type: Type.STRING,
            description: 'Satu judul ringkas (3-6 kata, maksimal 60 karakter, tanpa tanda kutip, titik dua panjang, atau titik akhir).',
          },
        },
        required: ['title'],
      },
      jsonShapeHint: `{
  "title": "string (3-6 kata, maks 60 karakter, tanpa tanda kutip atau titik akhir)"
}`,
    });

  const generatedTitle = cleanGeneratedTitle(result?.title || '');
  if (!generatedTitle) {
    throw new DiscoverApiError('AI belum berhasil menyusun judul. Coba ulangi.', 502);
  }

  return {
    success: true,
    providerUsed,
    modelUsed,
    fallbackUsed,
    aiTrace,
    result: {
      title: generatedTitle,
      sampled,
      contentLength,
    },
  };
}
