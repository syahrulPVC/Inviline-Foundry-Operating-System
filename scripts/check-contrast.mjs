// Rasio kontras WCAG 2.x untuk token di src/styles/tokens.css: teks ≥ 4.5:1, tepi kontrol/fokus/ikon ≥ 3:1.
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../src/styles/tokens.css', import.meta.url), 'utf8');
const tokens = Object.fromEntries([...css.matchAll(/--color-([\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));

/** `#rrggbb` atau `rgb(r g b / a)` → [r, g, b, a]. */
function parse(name) {
  const v = tokens[name];
  const hex = v?.match(/^#([0-9a-f]{6})$/i)?.[1];
  if (hex) return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)).concat(1);
  const rgb = v?.match(/^rgb\((\d+) (\d+) (\d+) \/ ([\d.]+)\)$/);
  if (!rgb) throw new Error(`token --color-${name} tidak ada atau formatnya tidak dikenali: ${v}`);
  return rgb.slice(1).map(Number);
}
const luminance = (rgb) => {
  const [r, g, b] = rgb.map((c) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
function ratio(fg, bg) {
  const b = parse(bg);
  const f = parse(fg);
  const [x, y] = [luminance([0, 1, 2].map((i) => f[i] * f[3] + b[i] * (1 - f[3]))), luminance(b.slice(0, 3))].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

const SURFACES = ['void', 'field', 'panel', 'panel-2', 'steel', 'steel-2'];
const RULES = [
  [['ink', 'ink-2', 'ink-3'], ['void', 'field', 'panel', 'panel-2'], 7],
  [['ink', 'ink-2', 'ink-3', 'ink-4'], SURFACES, 4.5],
  [['forge'], ['ink', 'chrome', 'lime-300', 'lime-400'], 4.5],
  [['line-control'], ['field', 'panel'], 3],
  [['focus'], SURFACES, 3],
  [['steel-4'], ['field', 'panel', 'panel-2'], 3], // ikon saja, bukan teks
];
let count = 0;
let bad = 0;
for (const [fgs, bgs, min] of RULES)
  for (const fg of fgs)
    for (const bg of bgs) {
      const r = ratio(fg, bg);
      count += 1;
      if (process.argv.includes('--list')) console.log(`${fg} / ${bg}: ${r.toFixed(2)} (min ${min})`);
      if (r < min) { console.error(`✗ ${fg} di atas ${bg}: ${r.toFixed(2)}:1, minimal ${min}:1`); bad += 1; }
    }
if (bad) process.exit(1);
console.log(`Kontras OK — ${count} pasangan token.`);
