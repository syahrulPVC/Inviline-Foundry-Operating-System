/**
 * Vercel Function: POST /api/generate-copy
 * Generator copy marketing (Claude) untuk halaman /f/marketing.
 * Butuh env server `ANTHROPIC_API_KEY` (Vercel → Settings → Environment Variables).
 * Logika ada di server/generateCopy.js (juga dipakai middleware `npm run dev`).
 */
import { handleGenerateCopy } from '../server/generateCopy.js';

export default async function handler(req, res) {
  const { status, json } = await handleGenerateCopy({ method: req.method, body: req.body, headers: req.headers }, process.env);
  res.setHeader('Cache-Control', 'no-store');
  res.status(status).json(json);
}
