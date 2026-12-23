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
    plugins: [stripSecretEnvPlugin(), react(), tailwindcss(), copyApiPlugin(env)],
    worker: { format: 'es' },
    optimizeDeps: { exclude: ['woff2-encoder'] },
    server: { port: 5173, open: false },
  };
});
