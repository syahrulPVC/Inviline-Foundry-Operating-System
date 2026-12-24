/**
 * Pembaca glyph dari bentuk — logika murni (tanpa browser). Mengenali tanda baca dan huruf
 * multilingual pada lembar glyph, supaya designer tidak wajib melampirkan daftar nama.
 *
 * - Tanda baca/simbol: dibandingkan dengan font acuan (bentuk, ukuran, posisi terhadap baseline).
 * - Multilingual: huruf dasar dicocokkan dengan A–Z a–z milik lembar itu sendiri, lalu sisanya
 *   (aksen) dibandingkan dengan aksen font acuan.
 * Satu karakter dipakai paling banyak sekali per lembar. Yang tidak cukup mirip dibiarkan tanpa nama.
 *
 * "Glyph" di sini = { x0, y0, x1, y1, runs, parts }: `runs` potongan baris piksel, `parts` jumlah bentuk terpisah.
 */
const N = 20;
/** Tinggi huruf besar pada mask pencocokan. */
const CAP = 40;
export const MAX_COST = 0.62;

export const PUNCT_CHARS = [...'.,:;…!¡?¿·•*#/\\-–—_()[]{}‚„“”‘’«»‹›"\'@&¶§©®™°|¦†‡+−×÷=≠<>≤≥±≈~¬^∞∫∑∏√∂%‰$¢€£¥ƒ₩₹₽₺₿`´¨¯¸˛ˆˇ˘˙˚˜˝'];
/** Tidak ada di font bawaan aplikasi; bentuk acuannya dari src/assets/glyph-reference/symbols.woff. */
export const SYMBOL_CHARS = [...'‡≠≤≥≈∞∫∑∏√∂‰₩₹₺˛˘˙'];
/** Bentuknya sering kembar dengan tanda umum (^ vs ˆ, - vs −, ± vs ≤ ≥) atau jarang ada di lembar → butuh kecocokan lebih kuat. */
const handicap = (c) => (c === 'ˆ' ? 0.06 : '´¨¯¸˛ˇ˘˙˚˜˝−'.includes(c) ? 0.03 : 'ƒ₩₹₽₺₿∞∫∑∏√∂¬'.includes(c) ? 0.25 : c === '±' ? 0.14 : 0);
const STROKED = { Ø: 'O', ø: 'o', Ð: 'D', Đ: 'D', đ: 'd', Ħ: 'H', ħ: 'h', Ŧ: 'T', ŧ: 't', Ł: 'L', ł: 'l' };
const JOINED = { Æ: 'AE', æ: 'ae', Œ: 'OE', œ: 'oe' };
const WHOLE = [...'ÆæŒœßẞÞþðŊŋ'];
const MARK_BELOW = '\u0327\u0328\u0326';
const ACCENTED = [];
for (let cp = 0xc0; cp <= 0x21b; cp += cp === 0x17e ? 0x218 - 0x17e : 1) {
  const c = String.fromCodePoint(cp);
  const d = [...c.normalize('NFD')];
  if (d.length === 2) ACCENTED.push({ char: c, base: d[0], mark: d[1] });
}
for (const base of 'Ee') ACCENTED.push({ char: `${base}\u0303`.normalize('NFC'), base, mark: '\u0303' }); // Ẽ ẽ
/** Karakter yang harus tersedia di font acuan. */
const BASIC = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'];
export const REFERENCE_CHARS = { basic: BASIC, punct: PUNCT_CHARS, accented: ACCENTED, stroked: STROKED, whole: WHOLE };
export const MULTI_CHARS = [...ACCENTED.map((a) => a.char), ...Object.keys(STROKED), ...WHOLE, 'ı'];

/** Runs → mask biner. `k` skala, (ox, oy) titik asal dalam piksel sumber. */
function paint(runs, ox, oy, k, w, h) {
  const acc = new Float32Array(w * h);
  for (const r of runs) {
    const a = (r.x0 - ox) * k;
    const b = (r.x1 - ox) * k;
    const t = (r.y0 - oy) * k;
    const e = (r.y0 + 1 - oy) * k;
    for (let y = Math.max(0, Math.floor(t)); y < Math.min(h, e); y += 1) {
      const dy = Math.min(e, y + 1) - Math.max(t, y);
      for (let x = Math.max(0, Math.floor(a)); x < Math.min(w, b); x += 1) acc[y * w + x] += dy * (Math.min(b, x + 1) - Math.max(a, x));
    }
  }
  return acc;
}

/** Bentuk dinormalkan ke kotak N×N (tak peduli ukuran & proporsi), panjang vektor 1. */
function shapeVector(runs, box) {
  const w = box.x1 - box.x0;
  const h = box.y1 - box.y0;
  const v = new Float32Array(N * N);
  for (const r of runs) {
    const t = ((r.y0 - box.y0) * N) / h;
    const e = ((r.y0 + 1 - box.y0) * N) / h;
    const a = ((r.x0 - box.x0) * N) / w;
    const b = ((r.x1 - box.x0) * N) / w;
    for (let y = Math.floor(t); y < Math.min(N, e); y += 1) {
      const dy = Math.min(e, y + 1) - Math.max(t, y);
      for (let x = Math.floor(a); x < Math.min(N, b); x += 1) v[y * N + x] += dy * (Math.min(b, x + 1) - Math.max(a, x));
    }
  }
  const out = new Float32Array(N * N);
  let sum = 0;
  for (let y = 0; y < N; y += 1)
    for (let x = 0; x < N; x += 1) {
      let s = 4 * v[y * N + x];
      if (x) s += v[y * N + x - 1];
      if (x < N - 1) s += v[y * N + x + 1];
      if (y) s += v[(y - 1) * N + x];
      if (y < N - 1) s += v[(y + 1) * N + x];
      out[y * N + x] = s;
      sum += s * s;
    }
  const len = Math.sqrt(sum) || 1;
  return out.map((x) => x / len);
}
const dot = (a, b) => {
  let s = 0;
  for (let i = 0; i < a.length; i += 1) s += a[i] * b[i];
  return s;
};

/** Ciri satu bentuk: ukuran dalam satuan tinggi huruf besar. */
function features(g, h) {
  return { v: shapeVector(g.runs, g), w: (g.x1 - g.x0) / h, h: (g.y1 - g.y0) / h, parts: g.parts };
}
const shapeCost = (a, b) => 1 - dot(a.v, b.v) + 0.12 * Math.min(1.5, Math.abs(Math.log(a.w / b.w))) + 0.12 * Math.min(1.5, Math.abs(Math.log(a.h / b.h))) + (a.parts === b.parts ? 0 : 0.12);

// ---------------------------------------------------------------------------
// Aksen
// ---------------------------------------------------------------------------
/** Bentuk terpisah pada mask kecil → runs per komponen dijadikan satu glyph. */
function maskGlyph(mask, w, h) {
  const runs = [];
  const box = { x0: w, y0: h, x1: 0, y1: 0 };
  const seen = new Uint8Array(w * h);
  let parts = 0;
  let area = 0;
  for (let i = 0; i < mask.length; i += 1) {
    if (!mask[i] || seen[i]) continue;
    const stack = [i];
    const cells = [];
    seen[i] = 1;
    while (stack.length) {
      const c = stack.pop();
      cells.push(c);
      const x = c % w;
      for (const n of [x ? c - 1 : -1, x < w - 1 ? c + 1 : -1, c - w, c + w]) if (n >= 0 && n < mask.length && mask[n] && !seen[n]) { seen[n] = 1; stack.push(n); }
    }
    if (cells.length < 6) continue; // sisa tepi
    parts += 1;
    area += cells.length;
    for (const c of cells) {
      const x = c % w;
      const y = (c - x) / w;
      runs.push({ x0: x, x1: x + 1, y0: y });
      box.x0 = Math.min(box.x0, x);
      box.x1 = Math.max(box.x1, x + 1);
      box.y0 = Math.min(box.y0, y);
      box.y1 = Math.max(box.y1, y + 1);
    }
  }
  return parts ? { ...box, runs, parts, area } : null;
}

/** Ada ruang kosong yang terkurung tinta (cincin ˚), sekalipun cincinnya gepeng. */
function hasHole(mask, w, h) {
  const seen = new Uint8Array(mask);
  const stack = [];
  for (let x = 0; x < w; x += 1) stack.push(x, (h - 1) * w + x);
  for (let y = 0; y < h; y += 1) stack.push(y * w, y * w + w - 1);
  while (stack.length) {
    const c = stack.pop();
    if (seen[c]) continue;
    seen[c] = 1;
    const x = c % w;
    for (const n of [x ? c - 1 : -1, x < w - 1 ? c + 1 : -1, c - w, c + w]) if (n >= 0 && n < seen.length && !seen[n]) stack.push(n);
  }
  return seen.includes(0);
}
/** Biaya aksen berlubang yang dibandingkan dengan aksen pejal (˚ gepeng ≈ ¯). Sebaliknya tidak: cincin yang menempel pada A bisa terbuka. */
const HOLE_COST = 0.25;
/** Aksen yang jarang ada di lembar (ā ă ą ő …) butuh kecocokan lebih kuat daripada Latin-1 & huruf umum. */
const RARE_COST = 0.06;
const COMMON_ACCENTS = /[\u00c0-\u00ffŠšŽžŸŚśŹźẼẽĨĩŨũĢģŞş]/;

const PAD = 4;
/** Toleransi baseline (piksel mask) antar glyph satu baris. */
const SHIFT = 4;
/** Mask glyph pada skala CAP; baris `base` = baseline. */
function toMask(g, baseline, h) {
  const k = CAP / h;
  const up = Math.ceil((baseline - g.y0) * k) + PAD;
  const w = Math.ceil((g.x1 - g.x0) * k) + 2 * PAD;
  const rows = up + Math.ceil(Math.max(0, g.y1 - baseline) * k) + PAD;
  const acc = paint(g.runs, g.x0 - PAD / k, baseline - up / k, k, w, rows);
  const on = new Uint8Array(acc.length);
  let area = 0;
  for (let i = 0; i < acc.length; i += 1) if (acc[i] > 0.5) { on[i] = 1; area += 1; }
  return { on, w, h: rows, up, area, cut: g.cut ?? 0 };
}

/**
 * Letakkan huruf dasar `L` di dalam `g` → { miss, dx, dy } posisi terbaik. Baseline boleh meleset sedikit.
 * `g.cut` (-1 kiri, 1 kanan): glyph terpotong tepi lembar, jadi bagian `L` di luar tepi itu tidak dinilai.
 */
function fitBase(g, L) {
  const slack = g.w - L.w;
  let best = { miss: 1, dx: 0, dy: 0 };
  if (g.cut ? slack < -0.4 * L.w : slack < -4 || L.area > g.area * 1.15) return best;
  L.points ??= Array.from(L.on.keys()).filter((i) => L.on[i]);
  const tryAt = (dx, dy, step) => {
    let hit = 0;
    let n = 0;
    for (let i = 0; i < L.points.length; i += step) {
      const x = (L.points[i] % L.w) + dx;
      const y = Math.floor(L.points[i] / L.w) - L.up + g.up + dy;
      if ((g.cut > 0 && x >= g.w - PAD - 1) || (g.cut < 0 && x <= PAD)) continue;
      n += 1;
      if (x >= 0 && x < g.w && y >= 0 && y < g.h && g.on[y * g.w + x]) hit += 1;
    }
    return n * step < 0.6 * L.points.length ? 1 : 1 - hit / n;
  };
  for (let dy = -SHIFT; dy <= SHIFT; dy += 1)
    for (let dx = Math.min(0, slack) - 2; dx <= Math.max(0, slack) + 2; dx += 1) {
      const miss = tryAt(dx, dy, 7) + 0.004 * Math.abs(dy);
      if (miss < best.miss) best = { miss, dx, dy };
    }
  return { ...best, miss: tryAt(best.dx, best.dy, 1) };
}

/** g − L → aksen di atas, di bawah, dan luas sisa di badan huruf (relatif luas L). */
function residue(g, L, { dx, dy }) {
  const above = new Uint8Array(g.on.length);
  const below = new Uint8Array(g.on.length);
  const top = g.up + dy - (L.up - PAD);
  const bottom = g.up + dy + (L.h - L.up - PAD);
  let inside = 0;
  for (let y = 0; y < g.h; y += 1)
    for (let x = 0; x < g.w; x += 1) {
      if (!g.on[y * g.w + x]) continue;
      let near = false;
      const ly = y - g.up - dy + L.up;
      const lx = x - dx;
      for (let j = -1; j <= 1 && !near; j += 1) for (let i = -1; i <= 1; i += 1) if (ly + j >= 0 && ly + j < L.h && lx + i >= 0 && lx + i < L.w && L.on[(ly + j) * L.w + lx + i]) { near = true; break; }
      if (near) continue;
      if (y < top) above[y * g.w + x] = 1;
      else if (y >= bottom - 1) below[y * g.w + x] = 1;
      else inside += 1;
    }
  const pack = (m) => {
    const c = maskGlyph(m, g.w, g.h);
    return c && { ...features(c, CAP), area: c.area, open: !hasHole(m, g.w, g.h) };
  };
  return { above: pack(above), below: pack(below), inside: inside / L.area };
}

// ---------------------------------------------------------------------------
// Font acuan
// ---------------------------------------------------------------------------
/**
 * @param fonts daftar { h, baseline, glyphs: Map<char, glyph> } hasil render font acuan
 */
export function buildReference(fonts) {
  const punct = new Map();
  const whole = new Map();
  const columns = new Map(); // huruf khusus sebagai kolom, untuk stretchCost
  const basic = new Map();
  const marks = new Map();
  const letters = [];
  const push = (map, key, value) => map.set(key, [...(map.get(key) ?? []), value]);
  for (const { h, baseline, glyphs } of fonts) {
    const placed = (g) => ({ ...features(g, h), top: (baseline - g.y0) / h, bottom: (baseline - g.y1) / h });
    for (const c of BASIC) if (glyphs.has(c)) push(basic, c, placed(glyphs.get(c)));
    for (const c of PUNCT_CHARS) if (glyphs.has(c)) push(punct, c, placed(glyphs.get(c)));
    for (const c of [...WHOLE, ...Object.keys(STROKED)]) if (glyphs.has(c)) {
      push(whole, c, placed(glyphs.get(c)));
      push(columns, c, columnsOf(toMask(glyphs.get(c), baseline, h)));
    }
    const own = new Map();
    const base = (c) => {
      if (!own.has(c)) own.set(c, toMask(glyphs.get(c), baseline, h));
      return own.get(c);
    };
    letters.push({ base, has: (c) => glyphs.has(c) });
    for (const { char, base: b, mark } of ACCENTED) {
      const from = { i: 'ı', j: 'ȷ' }[b] ?? b;
      if (!glyphs.has(char) || !glyphs.has(from)) continue;
      const g = toMask(glyphs.get(char), baseline, h);
      const L = base(from);
      const r = residue(g, L, fitBase(g, L));
      const m = MARK_BELOW.includes(mark) ? r.below : r.above;
      if (m && marks.size < 400) push(marks, mark, m);
    }
  }
  // Satu aksen muncul di banyak huruf; beberapa contoh per aksen sudah cukup.
  for (const [k, list] of marks) marks.set(k, list.filter((_, i) => i % Math.ceil(list.length / 12) === 0));
  return { punct, basic, whole, columns, marks, letters };
}

// ---------------------------------------------------------------------------
// Penugasan karakter (metode Hungaria): baris = glyph, kolom = karakter + "tidak dikenal"
// ---------------------------------------------------------------------------
export function assign(cost, limit) {
  const n = cost.length;
  if (!n) return [];
  const m = cost[0].length + n;
  const at = (i, j) => (j < cost[0].length ? Math.min(cost[i][j], 9) : limit);
  const u = Array(n + 1).fill(0);
  const v = Array(m + 1).fill(0);
  const p = Array(m + 1).fill(0);
  const way = Array(m + 1).fill(0);
  for (let i = 1; i <= n; i += 1) {
    p[0] = i;
    let j0 = 0;
    const min = Array(m + 1).fill(Infinity);
    const used = Array(m + 1).fill(false);
    do {
      used[j0] = true;
      const i0 = p[j0];
      let delta = Infinity;
      let j1 = 0;
      for (let j = 1; j <= m; j += 1) {
        if (used[j]) continue;
        const c = at(i0 - 1, j - 1) - u[i0] - v[j];
        if (c < min[j]) { min[j] = c; way[j] = j0; }
        if (min[j] < delta) { delta = min[j]; j1 = j; }
      }
      for (let j = 0; j <= m; j += 1) if (used[j]) { u[p[j]] += delta; v[j] -= delta; } else min[j] -= delta;
      j0 = j1;
    } while (p[j0]);
    do { p[j0] = p[way[j0]]; j0 = way[j0]; } while (j0);
  }
  const out = Array(n).fill(-1);
  for (let j = 1; j <= cost[0].length; j += 1) if (p[j]) out[p[j] - 1] = j - 1;
  return out;
}

/** Selisih biaya yang menandakan glyph memang kembar dari karakter yang sudah dipakai (mis. `|` digambar dua kali). */
const DUPLICATE = 0.12;
/** Batas cocok: hanya glyph yang lebih buruk dari ini diganti menjadi kembaran, dan kembarannya harus sebaik ini. */
const SURE = 0.3;
/** Kecocokan yang cukup untuk disebut kembaran. */
const TWIN = 0.33;
/** Penugasan → nama. Glyph kembar memakai nama yang sama, bukan dipaksa menjadi karakter sisa. */
function nameAll(cost, chars) {
  return assign(cost, MAX_COST).map((j, i) => {
    const best = cost[i].indexOf(Math.min(...cost[i]));
    const own = j < 0 ? MAX_COST : cost[i][j];
    const at = own > SURE && cost[i][best] <= TWIN && cost[i][best] + DUPLICATE < own ? best : j;
    return { name: at < 0 ? '' : chars[at], cost: at < 0 ? null : cost[i][at] };
  });
}

/** Baseline baris: kandidat = tepi bawah glyph; dipilih yang total biayanya terkecil. */
function bestBaseline(row, h, costAt, step = 0.03) {
  const bottoms = [];
  for (const y of row.map((g) => g.y1).sort((a, b) => a - b)) if (!bottoms.length || y - bottoms.at(-1) > step * h) bottoms.push(y);
  let best = null;
  for (const b of bottoms) {
    const costs = costAt(b);
    const total = costs.reduce((s, c) => s + Math.min(MAX_COST, Math.min(...c)), 0);
    if (!best || total < best.total) best = { total, costs };
  }
  return best.costs;
}

/** Biaya glyph yang tidak cocok dengan satu pun slot. */
const SKIP_COST = 0.8;
/** Penalti per kotak bila glyph bergeser dari captionnya. */
const DRIFT_COST = 0.05;
/**
 * Huruf/angka yang urutannya diketahui (A–Z atau caption kotak) tetapi mungkin ada yang hilang:
 * penjajaran monoton glyph ↔ slot dengan total biaya bentuk terkecil.
 * @param glyphs [{ glyph, baseline }] urutan baca · @param slots [{ char, x? }]
 */
export function readOrdered(glyphs, h, slots, ref) {
  const xs = slots.map((s) => s.x).filter(Number.isFinite);
  const step = xs.length > 1 ? (xs.at(-1) - xs[0]) / (xs.length - 1) : 0;
  const cost = glyphs.map(({ glyph: g, baseline }) => {
    const f = features(g, h);
    return slots.map(({ char, x }) => {
      const refs = ref.basic.get(char);
      if (!refs) return 9;
      const shape = Math.min(...refs.map((r) => shapeCost(f, r) + 0.5 * Math.abs((baseline - g.y0) / h - r.top) + 0.5 * Math.abs((baseline - g.y1) / h - r.bottom)));
      return shape + (step && Number.isFinite(x) ? DRIFT_COST * Math.min(4, Math.abs((g.x0 + g.x1) / 2 - x) / step) : 0);
    });
  });
  const n = glyphs.length;
  const m = slots.length;
  const best = Array.from({ length: n + 1 }, () => new Float64Array(m + 1));
  for (let i = 1; i <= n; i += 1) best[i][0] = i * SKIP_COST;
  for (let i = 1; i <= n; i += 1) for (let j = 1; j <= m; j += 1) best[i][j] = Math.min(best[i][j - 1], best[i - 1][j] + SKIP_COST, best[i - 1][j - 1] + cost[i - 1][j - 1]);
  const out = glyphs.map(() => ({ name: '', cost: null }));
  for (let i = n, j = m; i > 0 && j > 0; ) {
    if (best[i][j] === best[i][j - 1]) j -= 1;
    else if (best[i][j] === best[i - 1][j] + SKIP_COST) i -= 1;
    else {
      out[i - 1] = { name: slots[j - 1].char, cost: cost[i - 1][j - 1] };
      i -= 1;
      j -= 1;
    }
  }
  return out;
}

/** Karakter yang tertulis di caption dekat glyph lebih mungkin benar daripada kembarannya; pengaruhnya habis setelah NEAR kotak. */
const CAPTION_BONUS = 0.2;
const NEAR = 6;
/** Simpangan tepi terbesar (relatif lebar batang) yang masih dianggap lurus. */
const STRAIGHT_EDGE = 0.08;
/** Kemiringan batang ke kanan bawah yang menandakan ` dan bukan '. */
const GRAVE_LEAN = 0.1;
/**
 * Kutip di atas menurut bentuk coretan kirinya: tepi lurus = ` ' ", kepala di atas = ’ ”, kepala di bawah = ‘ “.
 * Kutip lurus boleh miring; font acuan tidak punya contohnya.
 */
export function quoteOf(g) {
  const byRow = new Map();
  for (const x of g.runs) byRow.set(x.y0, [...(byRow.get(x.y0) ?? []), x]);
  const pair = g.parts === 2;
  const rows = [...byRow.values()].filter((x) => x.length === (pair ? 2 : 1)).map((x) => x.reduce((a, b) => (b.x0 < a.x0 ? b : a))).sort((a, b) => a.y0 - b.y0);
  if (g.parts > 2 || rows.length < 8) return '';
  const wide = (list) => list.reduce((n, x) => n + x.x1 - x.x0, 0) / list.length;
  // Ujung yang membulat tidak ikut dinilai.
  const body = rows.slice(Math.ceil(rows.length * 0.2), Math.floor(rows.length * 0.8));
  const bend = (edge) => {
    const [a, b] = [body[0], body.at(-1)];
    return Math.max(...body.map((x) => Math.abs(x[edge] - a[edge] - ((b[edge] - a[edge]) * (x.y0 - a.y0)) / (b.y0 - a.y0)))) / wide(body);
  };
  if (Math.max(bend('x0'), bend('x1')) <= STRAIGHT_EDGE + 1 / wide(body)) {
    if (pair) return '"';
    const [a, b] = [body[0], body.at(-1)];
    return (b.x0 + b.x1 - a.x0 - a.x1) / 2 / (b.y0 - a.y0) > GRAVE_LEAN ? '`' : "'";
  }
  const half = Math.floor(rows.length / 2);
  const closing = wide(rows.slice(0, half)) > wide(rows.slice(-half));
  return closing ? (pair ? '”' : '’') : pair ? '“' : '‘';
}
const QUOTES = '`\'"‘’“”';
/** Biaya terbesar agar `˛` dianggap cermin dari `¸` lembar itu. */
const MIRROR_COST = 0.15;

/**
 * Tanda yang bentuknya sama dan hanya berbeda ukuran dibandingkan dengan sesamanya di lembar itu:
 * garis terpendek = `-`, titik tengah yang jelas lebih besar dari `.` = `•`. Tanda kurung sudut mengikuti pasangannya.
 */
function settleTwins(read, glyphs, h) {
  const out = read.map((x) => ({ ...x }));
  const width = (i) => glyphs[i].x1 - glyphs[i].x0;
  const at = (c) => out.findIndex((x) => x.name === c);
  const dashes = out.flatMap((x, i) => (x.name && '-–—−'.includes(x.name) ? [i] : [])).sort((a, b) => width(a) - width(b));
  if (dashes.length > 1 && width(dashes[0]) < 0.9 * width(dashes[1]) && out[dashes[0]].name !== '-') {
    const holder = at('-');
    if (holder >= 0) out[holder].name = out[dashes[0]].name;
    out[dashes[0]].name = '-';
  }
  const [dot, middle, bullet] = ['.', '·', '•'].map(at);
  if (dot >= 0 && middle >= 0 && width(middle) > 1.3 * width(dot) && (bullet < 0 || out[bullet].cost > SURE)) {
    if (bullet >= 0) out[bullet].name = '';
    out[middle].name = '•';
  }
  // `‹ ›` dan `< >` selalu digambar berpasangan.
  for (const [open, close, wrongOpen, wrongClose] of [['‹', '›', '<', '>'], ['<', '>', '‹', '›']]) {
    const [i, j] = [at(open), at(close)];
    if (i < 0 && j > 0 && out[j - 1].name === wrongOpen && at(wrongClose) < 0) out[j - 1].name = open;
    if (j < 0 && i >= 0 && out[i + 1]?.name === wrongClose && at(wrongOpen) < 0) out[i + 1].name = close;
  }
  // Setinggi & sejajar `«`, tetapi lebih ramping = `‹ ›`, bukan `< >`.
  const [guillemet, less, greater] = ['«', '<', '>'].map(at);
  if (guillemet >= 0 && less >= 0 && greater === less + 1 && at('‹') < 0 && at('›') < 0) {
    const [a, b] = [glyphs[guillemet], glyphs[less]];
    if (Math.abs(a.y0 - b.y0) + Math.abs(a.y1 - b.y1) < 0.1 * h && width(less) < 0.75 * width(guillemet)) [out[less].name, out[greater].name] = ['‹', '›'];
  }
  // Kutip dinilai bersama: dipakai hanya bila tiap glyph mendapat tanda yang berbeda.
  const quotes = out.flatMap((x, i) => (x.name && QUOTES.includes(x.name) ? [i] : []));
  const shapes = quotes.map((i) => quoteOf(glyphs[i]));
  if (shapes.every(Boolean) && new Set(shapes).size === shapes.length) quotes.forEach((i, k) => { out[i].name = shapes[k]; });
  // `˛` sering digambar sebagai cermin `¸`.
  const cedilla = at('¸');
  if (cedilla >= 0 && at('˛') < 0) {
    const own = features(glyphs[cedilla], h);
    const flip = (g) => ({ ...g, runs: g.runs.map((x) => ({ ...x, x0: g.x0 + g.x1 - x.x1, x1: g.x0 + g.x1 - x.x0 })) });
    const near = (i) => Math.abs(glyphs[i].y0 - glyphs[cedilla].y0) < 0.1 * h;
    const hook = out.findIndex((x, i) => i !== cedilla && (!x.name || x.cost > SURE) && near(i) && shapeCost(features(flip(glyphs[i]), h), own) <= MIRROR_COST);
    if (hook >= 0) out[hook].name = '˛';
  }
  return out;
}

/** Tanda baca & simbol. `rows` = baris-baris glyph; hasil sejajar dengan rows.flat(). `expected` = caption tiap baris [{ char, x }]. */
export function readPunctuation(rows, h, ref, expected = []) {
  const chars = PUNCT_CHARS.filter((c) => ref.punct.has(c));
  const cost = rows.flatMap((row, at) => {
    const slots = expected[at] ?? [];
    const step = slots.length > 1 ? (slots.at(-1).x - slots[0].x) / (slots.length - 1) : 1;
    const xOf = new Map(slots.map((s) => [s.char, s.x]));
    const bonus = (g, c) => (xOf.has(c) ? CAPTION_BONUS * Math.max(0, 1 - Math.abs((g.x0 + g.x1) / 2 - xOf.get(c)) / (NEAR * step)) : 0);
    const f = row.map((g) => features(g, h));
    const shape = f.map((a) => chars.map((c) => ref.punct.get(c).map((r) => shapeCost(a, r))));
    return bestBaseline(row, h, (b) =>
      row.map((g, i) => chars.map((c, j) => handicap(c) - bonus(g, c) + Math.min(...ref.punct.get(c).map((r, k) => shape[i][j][k] + 0.5 * Math.abs((b - g.y0) / h - r.top) + 0.5 * Math.abs((b - g.y1) / h - r.bottom))))));
  });
  const read = nameAll(cost, chars);
  return expected.some((s) => s?.length) ? read : settleTwins(read, rows.flat(), h);
}

/** Badan i/j: semua baris di bawah celah kosong terakhir. */
function withoutDot(g) {
  const rows = new Set(g.runs.map((r) => r.y0));
  let y = g.y1 - 1;
  while (rows.has(y)) y -= 1;
  const runs = g.runs.filter((r) => r.y0 > y);
  return { x0: Math.min(...runs.map((r) => r.x0)), x1: Math.max(...runs.map((r) => r.x1)), y0: y + 1, y1: g.y1, runs, parts: 1 };
}

/** Potong glyph beraksen tanpa mengetahui huruf dasarnya: aksen atas dipisah celah kosong, aksen bawah oleh baseline. */
function cutMark(g, baseline, h, low) {
  let y = Math.round(baseline);
  if (!low) {
    const rows = new Set(g.runs.map((r) => r.y0));
    y = g.y0;
    while (rows.has(y)) y += 1;
  }
  const part = (runs) => {
    if (runs.length < 2) return null;
    const box = { runs, parts: 1, x0: Math.min(...runs.map((r) => r.x0)), x1: Math.max(...runs.map((r) => r.x1)), y0: Math.min(...runs.map((r) => r.y0)), y1: Math.max(...runs.map((r) => r.y0)) + 1 };
    return features(box, h);
  };
  const top = part(g.runs.filter((r) => r.y0 < y));
  const bottom = part(g.runs.filter((r) => r.y0 >= y));
  if (!top || !bottom) return null;
  const mark = low ? bottom : top;
  return mark.h > 0.45 ? null : { body: low ? top : bottom, mark: { ...mark, parts: null } };
}

/** Skala baris yang dicoba bila huruf multilingual digambar lebih besar/kecil dari A–Z a–z. */
const ROW_SCALES = [1.15, 1.32, 0.87, 0.76];
/** Ukuran yang dicoba untuk huruf khusus (ß đ ł), dan beda terbesar yang masih dianggap cocok. */
const SPECIAL_SCALES = [1, 0.74, 1.32];
const STRETCH_LIMIT = 0.08;
const SPECIAL_SHAPE = 0.5;
/** Huruf tegak & tinggi yang bentuknya tetap khas setelah diregangkan (æ œ ø tidak: saling menyerupai). */
const STRETCHED = 'ßẞþÞðđłŁ';
/** ł selalu ramping; Æ yang diregangkan bisa menyerupainya. */
const MAX_SLIM = 0.75;
/** Garis setipis ini hampir selalu "cocok" setelah diregangkan, jadi tidak dinilai dengan cara itu. */
const MIN_DENSITY = 0.25;
/** Biaya rata-rata baris yang dianggap sudah terbaca. */
const GOOD_ROW = 0.4;
/** Huruf multilingual. `own` = Map huruf → { glyph, baseline } dari lembar yang sama (boleh kosong). */
export function readMultilingual(rows, h, ref, own) {
  const letters = new Map();
  for (const [dotted, plain] of [['i', 'ı'], ['j', 'ȷ']]) if (own.has(dotted)) own = new Map(own).set(plain, { ...own.get(dotted), glyph: withoutDot(own.get(dotted).glyph) });
  for (const c of new Set([...ACCENTED.map((a) => a.base), ...Object.values(STROKED), ...'AEOaeo', 'ı', 'ȷ'])) {
    const hit = own.get(c);
    if (hit) letters.set(c, toMask(hit.glyph, hit.baseline, h));
    else if (!own.size && ref.letters[0]?.has(c)) letters.set(c, ref.letters[0].base(c));
  }
  // Huruf polos tanpa aksen di bagian ini (aksennya belum digambar) disebut apa adanya.
  const plainLetters = [...letters.keys()].filter((c) => !'ıȷ'.includes(c));
  const readRow = (row, k, guessing) => {
    const f = row.map((g) => features(g, k));
    const direct = (i, b, c) => Math.min(...(ref.whole.get(c) ?? []).map((r) => shapeCost(f[i], r) + 0.4 * Math.abs((b - row[i].y0) / k - r.top) + 0.4 * Math.abs((b - row[i].y1) / k - r.bottom)), 9);
    // Huruf dasar yang tidak ada di lembar (dihapus / belum digambar) dibandingkan dengan font acuan.
    const guess = (a, cut) => {
      const refs = ref.basic?.get(a.base);
      if (!guessing || !refs || !cut || !own.size || own.has(a.base) || !ref.marks.has(a.mark)) return 9;
      const mark = Math.min(...ref.marks.get(a.mark).map((x) => shapeCost({ ...cut.mark, parts: x.parts }, x)));
      return 0.12 + 0.8 * Math.min(...refs.map((r) => shapeCost(cut.body, r))) + 0.7 * mark;
    };
    return bestBaseline(row, k, (b) =>
      row.map((g, i) => {
        const m = toMask(g, b, k);
        const fit = new Map();
        for (const [c, L] of letters) {
          const at = fitBase(m, L);
          fit.set(c, at.miss < 0.45 ? { miss: at.miss, dx: at.dx, ...residue(m, L, at) } : null);
        }
        const cut = { above: cutMark(g, b, k, false), below: cutMark(g, b, k, true) };
        const plain = plainLetters.map((c) => {
          const r = fit.get(c);
          return r ? 0.15 + 2 * r.miss + 4 * r.inside + (r.above ? 1 : 0) + (r.below ? 1 : 0) : 9;
        });
        return MULTI_CHARS.map((c) => {
          if (c === 'ı') {
            const r = fit.get('ı');
            return r ? 2 * r.miss + r.inside + (r.above ? 1 : 0) + (r.below ? 1 : 0) : 9;
          }
          if (JOINED[c]) {
            const [l, e] = [...JOINED[c]].map((x) => fit.get(x));
            const whole = direct(i, b, c);
            return l && e && l.dx < e.dx ? Math.min(0.2 + whole, 0.6 * whole + 0.8 * (l.miss + e.miss)) : 0.3 + whole;
          }
          if (WHOLE.includes(c)) return direct(i, b, c) + 0.2;
          if (STROKED[c]) {
            const r = fit.get(STROKED[c]);
            return r ? 0.6 * direct(i, b, c) + 1.2 * r.miss + (r.above && !'Øø'.includes(c) ? 0.5 : 0) + (r.inside < 0.02 ? 0.4 : 0) : 9;
          }
          const a = ACCENTED_BY.get(c);
          const low = MARK_BELOW.includes(a.mark);
          const r = fit.get({ i: 'ı', j: 'ȷ' }[a.base] ?? a.base);
          if (!r) return guess(a, low ? cut.below : cut.above);
          const mark = low ? r.below : r.above;
          if (!mark || !ref.marks.has(a.mark)) return 9;
          const extra = low ? r.above : r.below;
          return 1.6 * r.miss + 1.2 * r.inside + 0.7 * Math.min(...ref.marks.get(a.mark).map((x) => shapeCost(mark, x) + (!mark.open && x.open ? HOLE_COST : 0))) + (extra ? 0.5 : 0) + (COMMON_ACCENTS.test(c) ? 0 : RARE_COST);
        }).concat(plain);
      }), 0.1);
  };
  // Huruf khusus sering digambar dengan lebar & ukuran sendiri: tiap kolom boleh diregangkan.
  const special = [...(ref.columns ?? [])].filter(([c]) => STRETCHED.includes(c)).map(([c, refs]) => ({ at: MULTI_CHARS.indexOf(c), refs, shapes: ref.whole.get(c) }));
  const stretched = (row, costs) => {
    const baseline = commonBaseline(row, h);
    row.forEach((g, i) => {
      if (g.runs.reduce((n, x) => n + x.x1 - x.x0, 0) < MIN_DENSITY * (g.x1 - g.x0) * (g.y1 - g.y0)) return;
      for (const k of SPECIAL_SCALES) {
        const cols = columnsOf(toMask(g, baseline, h * k));
        const f = features(g, h * k);
        for (const { at, refs, shapes } of special) {
          // Hanya ł yang wajar digambar kecil (Ł mini, æ besar = ß); bentuk yang jelas berbeda tidak perlu diregangkan.
          if ((k < 1 && MULTI_CHARS[at] !== 'ł') || (MULTI_CHARS[at] === 'ł' && g.x1 - g.x0 > MAX_SLIM * (g.y1 - g.y0)) || Math.min(...shapes.map((x) => shapeCost(f, x))) > SPECIAL_SHAPE) continue;
          const d = Math.min(...refs.map((x) => stretchCost(cols, x)));
          if (d <= STRETCH_LIMIT) costs[i][at] = Math.min(costs[i][at], 0.08 + 2.5 * d + (k === 1 ? 0 : 0.05));
        }
      }
    });
    return costs;
  };
  const average = (costs) => costs.reduce((s, c) => s + Math.min(MAX_COST, Math.min(...c)), 0) / costs.length;
  const cost = rows.flatMap((row) => {
    const plain = readRow(row, h, true);
    // Skala dipilih dari sebagian glyph baris saja: lebih cepat, hasilnya sama.
    const sample = row.filter((_, i) => i % Math.ceil(row.length / 10) === 0);
    let scale = h;
    let best = average(readRow(sample, h, false));
    if (best > GOOD_ROW) for (const k of ROW_SCALES) {
      const next = average(readRow(sample, h * k, false));
      if (next < best - 0.03) [best, scale] = [next, h * k];
    }
    if (scale === h) return stretched(row, plain);
    // Beberapa glyph bisa tetap seukuran A–Z a–z.
    return stretched(row, readRow(row, scale, true).map((c, i) => (Math.min(...c) > GOOD_ROW ? c.map((x, j) => Math.min(x, plain[i][j] + 0.1)) : c)));
  });
  // Huruf mirip satu sama lain (Æ tipis ≈ ł), jadi kembaran tidak ditebak di sini.
  const all = [...MULTI_CHARS, ...plainLetters];
  return assign(cost, MAX_COST).map((j, i) => ({ name: j < 0 ? '' : all[j], cost: j < 0 ? null : cost[i][j] }));
}
const ACCENTED_BY = new Map(ACCENTED.map((a) => [a.char, a]));

// ---------------------------------------------------------------------------
// Alternates & ligatur — hanya dibandingkan dengan huruf milik lembar yang sama
// ---------------------------------------------------------------------------
/** Biaya tertinggi agar alternate / ligatur diberi nama. */
const ALT_COST = 0.27;
const LIGA_COST = 0.17;
/** Bila A–Z a–z lembar tidak lengkap, huruf penyusunnya bisa jadi yang hilang → hanya yang sangat mirip. */
const LIGA_COST_PARTIAL = 0.075;
/** Ligatur yang lazim; rangkaian lain terbaca bila huruf-hurufnya bisa ditemukan di dalam bentuknya. */
const COMMON_LIGA = new Set('ff fi fl ffi ffl fj ffj fb fh fk ft fft ti tt tti tf ty st ct ch ck sp sh th Th TH THE THI TT LL LA EA AR AS AT NT NN FF OFF OO CO OC CA oo ee ll ss gg ry rt ts'.split(' '));

/** Kolom-kolom mask sebagai bit (96 baris, baseline di baris 72) agar bisa dibandingkan cepat. */
const WORDS = 3;
const BASE_ROW = 72;
function columnsOf(m) {
  const cols = [];
  for (let x = PAD; x < m.w - PAD; x += 1) {
    const on = new Uint32Array(WORDS);
    const wide = new Uint32Array(WORDS); // ditebalkan 1 piksel ke atas & bawah: toleransi pembulatan
    let ink = 0;
    for (let y = 0; y < m.h; y += 1) {
      if (!m.on[y * m.w + x]) continue;
      const r = y - m.up + BASE_ROW;
      if (r < 1 || r > WORDS * 32 - 2) continue;
      on[r >> 5] |= 1 << (r & 31);
      for (const q of [r - 1, r, r + 1]) wide[q >> 5] |= 1 << (q & 31);
      ink += 1;
    }
    cols.push({ on, wide, ink });
  }
  return cols;
}
function bits(n) {
  let v = n - ((n >>> 1) & 0x55555555);
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return Math.imul((v + (v >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
}
/**
 * Beda dua bentuk bila tiap kolom boleh diregangkan sendiri (dynamic time warping), 0 = sama.
 * Alternate lebar memanjangkan garis datarnya, bukan melebarkan seluruh huruf secara merata.
 */
function stretchCost(a, b) {
  let prev = null;
  for (const p of a) {
    const cur = [];
    for (let j = 0; j < b.length; j += 1) {
      const q = b[j];
      let d = 0;
      for (let k = 0; k < WORDS; k += 1) d += bits(p.on[k] & ~q.wide[k]) + bits(q.on[k] & ~p.wide[k]);
      const n = p.ink + q.ink;
      const from = [];
      if (prev && j) from.push([prev[j - 1], 1]);
      if (prev) from.push([prev[j], 0.5]);
      if (j) from.push([cur[j - 1], 0.5]);
      if (!from.length) { cur.push({ d, n }); continue; }
      let best = null;
      for (const [c, w] of from) {
        const next = { d: c.d + w * d, n: c.n + w * n };
        if (!best || next.d / (next.n || 1) < best.d / (best.n || 1)) best = next;
      }
      cur.push(best);
    }
    prev = cur;
  }
  const end = prev?.at(-1);
  return end?.n ? end.d / end.n : 1;
}
/** Baseline baris = tepi bawah yang paling umum. */
function commonBaseline(row, h) {
  const near = (y) => row.filter((g) => Math.abs(g.y1 - y) < 0.03 * h).length;
  return row.map((g) => g.y1).reduce((best, y) => (near(y) > near(best) ? y : best));
}
const lettersOf = (own, h, re) => new Map([...own].filter(([c]) => re.test(c)).map(([c, { glyph, baseline }]) => [c, toMask(glyph, baseline, h)]));

/** Satu huruf boleh punya beberapa alternate, tetapi varian berikutnya harus sedikit lebih mirip. */
const VARIANTS = 3;
const VARIANT_COST = 0.04;

/** Tebak karakter dasar tiap alternate. Hasil: nama dengan sufiks (`a.alt`, varian berikutnya `a.alt2`). */
export function readAlternates(rows, h, own, suffix) {
  const letters = [...lettersOf(own, h, /./)].map(([c, m]) => ({ c, cols: columnsOf(m), f: features(own.get(c).glyph, h) }));
  if (!letters.length) return rows.flat().map(() => ({ name: '' }));
  const cost = rows.flatMap((row) => {
    const baseline = commonBaseline(row, h);
    return row.map((g) => {
      const f = features(g, h);
      const cols = columnsOf(toMask(g, baseline, h));
      const one = letters.map((l) => stretchCost(cols, l.cols) + 0.5 * (1 - dot(f.v, l.f.v)) + (f.parts === l.f.parts ? 0 : 0.05) + (/\d/.test(l.c) ? 0.12 : 0));
      return Array.from({ length: VARIANTS }, (_, k) => one.map((x) => x + k * VARIANT_COST)).flat();
    });
  });
  const used = new Map();
  return assign(cost, ALT_COST).map((k, i) => {
    if (k < 0) return { name: '', cost: Math.min(...cost[i]) };
    const { c } = letters[k % letters.length];
    const n = (used.get(c) ?? 0) + 1;
    used.set(c, n);
    return { name: `${c}${suffix}${n > 1 ? `${/\d$/.test(suffix) ? '.' : ''}${n}` : ''}`, cost: cost[i][k] };
  });
}

/** Semua posisi mendatar yang masuk akal untuk huruf `L` di dalam ligatur `g`. */
function placements(g, L, c) {
  L.points ??= Array.from(L.on.keys()).filter((i) => L.on[i]);
  const score = (dx, dy, step) => {
    let hit = 0;
    let n = 0;
    for (let i = 0; i < L.points.length; i += step) {
      const x = (L.points[i] % L.w) + dx;
      const y = Math.floor(L.points[i] / L.w) - L.up + g.up + dy;
      n += 1;
      if (x >= 0 && x < g.w && y >= 0 && y < g.h && g.on[y * g.w + x]) hit += 1;
    }
    return 1 - hit / n;
  };
  const found = [];
  for (let dx = -3; dx <= g.w - L.w + 3; dx += 1) {
    let best = { miss: 1, dy: 0 };
    for (let dy = -2; dy <= 2; dy += 1) {
      const miss = score(dx, dy, 5);
      if (miss < best.miss) best = { miss, dy };
    }
    found.push({ c, L, dx, dy: best.dy, miss: best.miss, x0: dx + PAD, x1: dx + L.w - PAD });
  }
  return found.filter((p, i) => p.miss < 0.4 && p.miss <= (found[i - 1]?.miss ?? 1) && p.miss < (found[i + 1]?.miss ?? 1)).map((p) => ({ ...p, miss: score(p.dx, p.dy, 1) }));
}

/** Bagian `g` yang tidak tertutup huruf-huruf `chain` (toleransi 2 piksel). */
function uncovered(g, chain) {
  const cover = new Uint8Array(g.on.length);
  for (const { L, dx, dy } of chain)
    for (const i of L.points) {
      const x = (i % L.w) + dx;
      const y = Math.floor(i / L.w) - L.up + g.up + dy;
      for (let j = Math.max(0, y - 2); j <= Math.min(g.h - 1, y + 2); j += 1) for (let k = Math.max(0, x - 2); k <= Math.min(g.w - 1, x + 2); k += 1) cover[j * g.w + k] = 1;
    }
  let left = 0;
  for (let i = 0; i < g.on.length; i += 1) if (g.on[i] && !cover[i]) left += 1;
  return left / g.area;
}

const isUpper = (c) => c >= 'A' && c <= 'Z';
function spell(g, letters) {
  const all = [...letters].flatMap(([c, L]) => placements(g, L, c)).sort((a, b) => a.miss - b.miss).slice(0, 80);
  const start = PAD;
  const end = g.w - PAD;
  const chains = [];
  const grow = (chain, sum) => {
    const last = chain.at(-1);
    if (end - last.x1 <= 6) chains.push({ chain, sum });
    if (chain.length === 4) return;
    for (const p of all) {
      const overlap = last.x1 - p.x0;
      if (p.x0 <= last.x0 + 2 || overlap > 0.4 * Math.min(p.x1 - p.x0, last.x1 - last.x0) + 3 || -overlap > 0.5 * CAP) continue;
      if (isUpper(p.c) && !isUpper(last.c)) continue;
      grow([...chain, p], sum + p.miss);
    }
  };
  for (const p of all) if (Math.abs(p.x0 - start) <= 6) grow([p], p.miss);
  let best = { cost: Infinity, text: '' };
  const rough = chains.map((x) => {
    const text = x.chain.map((p) => p.c).join('');
    return { ...x, text, prior: (COMMON_LIGA.has(text) || text.length === 1 ? 0 : 0.12) + 0.02 * text.length };
  });
  rough.sort((a, b) => a.sum / a.chain.length + a.prior - b.sum / b.chain.length - b.prior);
  for (const x of rough.slice(0, 150)) {
    const cost = (1.5 * x.sum) / x.chain.length + 1.2 * uncovered(g, x.chain) + x.prior;
    if (cost < best.cost) best = { cost, text: x.text };
  }
  return best;
}

/** Ligatur → `f_i`; satu huruf saja → `O.liga`. */
/** Batang paling kanan terputus di atas baseline (titik i)? */
function dottedEnd(m) {
  const x = m.w - PAD - 3;
  let parts = 0;
  for (let y = 1; y < m.up; y += 1) if (m.on[y * m.w + x] && !m.on[(y - 1) * m.w + x]) parts += 1;
  return parts > 1;
}
export function readLigatures(rows, h, own) {
  const letters = lettersOf(own, h, /[A-Za-z]/);
  const cols = new Map([...letters].map(([c, m]) => [c, columnsOf(m)]));
  const limit = letters.size < 52 ? LIGA_COST_PARTIAL : LIGA_COST;
  const common = [...COMMON_LIGA].filter((t) => [...t].every((c) => cols.has(c))).map((text) => ({ text, cols: [...text].flatMap((c) => cols.get(c)) }));
  return rows.flatMap((row) => {
    const baseline = commonBaseline(row, h);
    return row.map((g) => {
      const m = toMask(g, baseline, h);
      const target = columnsOf(m);
      const { text: spelled } = spell(m, letters);
      let best = { cost: Infinity, text: '' };
      const consider = (text, parts, extra) => {
        const cost = stretchCost(target, parts) + extra;
        if (cost < best.cost) best = { cost, text };
      };
      for (const x of common) consider(x.text, x.cols, x.text === spelled ? 0 : 0.04);
      if (spelled && !COMMON_LIGA.has(spelled)) consider(spelled, [...spelled].flatMap((c) => cols.get(c)), spelled.length > 1 ? 0.05 : 0);
      // fi ≈ fl setelah diregangkan: bedanya hanya celah di bawah titik i.
      const twin = /[il]$/.test(best.text) && best.text.slice(0, -1) + (dottedEnd(m) ? 'i' : 'l');
      if (twin && COMMON_LIGA.has(twin)) best.text = twin;
      if (best.cost > limit) return { name: '', cost: best.cost };
      return { name: best.text.length > 1 ? [...best.text].join('_') : `${best.text}.liga`, cost: best.cost };
    });
  });
}

/** Selisih biaya rata-rata yang masih memihak alternates: satu huruf lebar mirip dua huruf kembar (`O` ↔ `OO`). */
const ALT_BIAS = 0.03;
/** Bagian yang mencampur ligatur & alternates: jenisnya ditentukan per baris. */
export function readMixed(rows, h, own, suffix) {
  const liga = rows.map((row) => readLigatures([row], h, own));
  const mean = (list) => list.reduce((s, x) => s + Math.min(1, x.cost ?? 1), 0) / list.length;
  const isAlt = rows.map((row, i) => mean(readAlternates([row], h, own, suffix)) <= mean(liga[i]) + ALT_BIAS);
  const alt = readAlternates(rows.filter((_, i) => isAlt[i]), h, own, suffix);
  let at = 0;
  return rows.flatMap((row, i) => row.map((_, j) => (isAlt[i] ? alt[at++] : liga[i][j])));
}
