// Cloudflare Pages Function: POST /api/ai/suggest-title
import { suggestTitleWithGemini, type AiServerEnv } from '../../../shared/geminiDiscover.ts';

export const onRequestPost = async (context: { request: Request; env: AiServerEnv }) => {
  try {
    const body = (await context.request.json()) as Parameters<typeof suggestTitleWithGemini>[1];
    const payload = await suggestTitleWithGemini(context.env, body);

    return new Response(JSON.stringify(payload), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err: any) {
    return new Response(
      JSON.stringify({
        success: false,
        error: err?.message || 'Gagal membuat judul otomatis.',
      }),
      {
        status: err?.status || 500,
        headers: { 'Content-Type': 'application/json' },
      }
    );
  }
};

export const onRequestOptions = async () => {
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    },
  });
};
