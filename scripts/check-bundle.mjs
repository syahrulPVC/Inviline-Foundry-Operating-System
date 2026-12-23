// Memastikan password tidak pernah masuk ke JavaScript produksi: build dengan password tiruan di
// `VITE_*`, lalu cari nilainya (dan akun demo lokal) di hasil build.
import { fileURLToPath } from 'node:url';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'vite';

const CANARY = 'canary-pw-7f3a91';
const FORBIDDEN = [CANARY, 'admin@inviline.local', 'team@inviline.local', 'inviline-team'];
for (const k of ['VITE_ADMIN_PASSWORD', 'VITE_TEAM_PASSWORD', 'VITE_OTHER_PASSWORD']) process.env[k] = CANARY;

const root = fileURLToPath(new URL('../', import.meta.url));
const outDir = mkdtempSync(join(tmpdir(), 'inviline-bundle-'));
let bad = 0;
try {
  await build({ root, logLevel: 'error', build: { outDir, emptyOutDir: true, minify: false } });
  const files = readdirSync(outDir, { recursive: true }).filter((f) => /\.(m?js|html|css)$/.test(f));
  if (!files.some((f) => /\.js$/.test(f))) throw new Error('build tidak menghasilkan JavaScript');
  for (const f of files) {
    const text = readFileSync(join(outDir, f), 'utf8');
    for (const s of FORBIDDEN) if (text.includes(s)) { console.error(`✗ ${f} berisi "${s}"`); bad += 1; }
  }
} finally {
  rmSync(outDir, { recursive: true, force: true });
}
if (bad) process.exit(1);
console.log('Bundle OK — tidak ada password VITE_* maupun akun demo di build produksi.');
