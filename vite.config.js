import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/**
 * Menyajikan `POST /api/generate-copy` saat `npm run dev` / `npm run preview` — padanan
 * Vercel Function `api/generate-copy.js`. Env dibaca di proses Node (server), termasuk
 * `ANTHROPIC_API_KEY` dari `.env` / `.env.local`; tanpa prefix `VITE_` sehingga
 * kunci TIDAK pernah ikut ter-bundle ke JavaScript browser.
 */
function copyApiPlugin(env) {
  const middleware = async (req, res, next) => {
    if (!req.url?.startsWith('/api/generate-copy')) return next();
    let raw = '';
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > 128 * 1024) break;
    }
    const { handleGenerateCopy } = await import('./server/generateCopy.js');
    const { status, json } = await handleGenerateCopy({ method: req.method, body: raw, headers: req.headers }, { ...env, ...process.env });
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify(json));
  };
  return {
    name: 'inviline-copy-api',
    configureServer(server) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    },
  };
}

export default defineConfig(({ mode }) => {
  // Prefix '' = semua variabel; hanya dipakai di sisi server (middleware), bukan `define`.
  const env = loadEnv(mode, process.cwd(), '');
  return {
    plugins: [react(), tailwindcss(), copyApiPlugin(env)],
    worker: { format: 'es' },
    optimizeDeps: { exclude: ['woff2-encoder'] },
    server: { port: 5173, open: false },
  };
});
