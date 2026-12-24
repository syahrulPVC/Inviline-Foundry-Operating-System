import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/**
 * Menyajikan `POST /api/generate-copy` & `/api/read-glyphs` saat `npm run dev` / `npm run preview` — padanan
 * Vercel Function di `api/`. Env dibaca di proses Node (server), termasuk
 * `ANTHROPIC_API_KEY` dari `.env` / `.env.local`; tanpa prefix `VITE_` sehingga
 * kunci TIDAK pernah ikut ter-bundle ke JavaScript browser.
 */
const API = {
  '/api/generate-copy': { limit: 128 * 1024, load: () => import('./server/generateCopy.js').then((m) => m.handleGenerateCopy) },
  '/api/read-glyphs': { limit: 4 * 1024 * 1024, load: () => import('./server/readGlyphs.js').then((m) => m.handleReadGlyphs) },
};
function apiPlugin(env) {
  const middleware = async (req, res, next) => {
    const route = API[req.url?.split('?')[0]];
    if (!route) return next();
    let raw = '';
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > route.limit) break;
    }
    const handle = await route.load();
    const { status, json } = await handle({ method: req.method, body: raw, headers: req.headers }, { ...env, ...process.env });
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify(json));
  };
  return {
    name: 'inviline-api',
    configureServer(server) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    },
  };
}

/**
 * Vite membundel SEMUA `VITE_*`, termasuk yang tidak dipakai kode. Password login lama
 * (`VITE_ADMIN_PASSWORD`, `VITE_TEAM_PASSWORD`) yang masih terpasang di Vercel / .env.local
 * dibuang di sini agar tidak pernah sampai ke browser. Diuji oleh `npm run check:bundle`.
 */
const SECRET_ENV = /^VITE_\w*(PASSWORD|PASSWD|SECRET)/i;
function stripSecretEnvPlugin() {
  return {
    name: 'inviline-strip-secret-env',
    enforce: 'pre',
    configResolved(config) {
      for (const key of Object.keys(config.env).filter((k) => SECRET_ENV.test(k))) {
        delete config.env[key];
        config.logger.warn(`[env] ${key} diabaikan: login memakai Supabase Auth. Hapus variabel ini.`);
      }
    },
  };
}

export default defineConfig(({ mode }) => {
  // Prefix '' = semua variabel; hanya dipakai di sisi server (middleware), bukan `define`.
  const env = loadEnv(mode, process.cwd(), '');
  return {
    plugins: [stripSecretEnvPlugin(), react(), tailwindcss(), apiPlugin(env)],
    worker: { format: 'es' },
    optimizeDeps: { exclude: ['woff2-encoder'] },
    server: { port: 5173, open: false },
  };
});
