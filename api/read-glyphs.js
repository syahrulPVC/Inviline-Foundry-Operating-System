/**
 * Vercel Function: POST /api/read-glyphs
 * Pembaca glyph kedua (Claude melihat gambar glyph) untuk Pembaca Glyph & Setoran.
 * Butuh env server `ANTHROPIC_API_KEY`. Logika ada di server/readGlyphs.js.
 */
import { handleReadGlyphs } from '../server/readGlyphs.js';

export default async function handler(req, res) {
  const { status, json } = await handleReadGlyphs({ method: req.method, body: req.body, headers: req.headers }, process.env);
  res.setHeader('Cache-Control', 'no-store');
  res.status(status).json(json);
}
