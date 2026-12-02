// Cloudflare Pages Function: POST /api/discover/synthesize
import { synthesizeWithGemini, type AiServerEnv } from '../../../shared/geminiDiscover.ts';

export const onRequestPost = async (context: { request: Request; env: AiServerEnv }) => {
  try {
    const body = (await context.request.json()) as Parameters<typeof synthesizeWithGemini>[1];
    const payload = await synthesizeWithGemini(context.env, body);

    return new Response(JSON.stringify(payload), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err: any) {
    return new Response(
      JSON.stringify({
        success: false,
        error: err?.message || 'Gagal menyusun sintesis dokumen.',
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
