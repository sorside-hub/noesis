// Cloudflare Pages Function: GET /api/health
import { getAiHealthSnapshot, type AiServerEnv } from '../../shared/geminiDiscover.ts';

export const onRequestGet = async (context: { env: AiServerEnv }) => {
  return new Response(
    JSON.stringify(getAiHealthSnapshot(context.env, 'cloudflare-pages')),
    {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }
  );
};
