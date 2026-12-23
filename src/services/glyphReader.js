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
/** Bentuknya sering kembar dengan tanda umum (^ vs ˆ, - vs −) atau jarang ada di lembar → butuh kecocokan lebih kuat. */
const handicap = (c) => (c === 'ˆ' ? 0.06 : '´¨¯¸˛ˇ˘˙˚˜˝−'.includes(c) ? 0.03 : 'ƒ₩₹₽₺₿∞∫∑∏√∂¬'.includes(c) ? 0.25 : 0);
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
/** Karakter yang harus tersedia di font acuan. */
export const REFERENCE_CHARS = { punct: PUNCT_CHARS, accented: ACCENTED, stroked: STROKED, whole: WHOLE };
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
    return c && { ...features(c, CAP), area: c.area };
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
  const marks = new Map();
  const letters = [];
  const push = (map, key, value) => map.set(key, [...(map.get(key) ?? []), value]);
  for (const { h, baseline, glyphs } of fonts) {
    const placed = (g) => ({ ...features(g, h), top: (baseline - g.y0) / h, bottom: (baseline - g.y1) / h });
    for (const c of PUNCT_CHARS) if (glyphs.has(c)) push(punct, c, placed(glyphs.get(c)));
    for (const c of [...WHOLE, ...Object.keys(STROKED)]) if (glyphs.has(c)) push(whole, c, placed(glyphs.get(c)));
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
  return { punct, whole, marks, letters };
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

/** Tanda baca & simbol. `rows` = baris-baris glyph; hasil sejajar dengan rows.flat(). */
export function readPunctuation(rows, h, ref) {
  const chars = PUNCT_CHARS.filter((c) => ref.punct.has(c));
  const cost = rows.flatMap((row) => {
    const f = row.map((g) => features(g, h));
    const shape = f.map((a) => chars.map((c) => ref.punct.get(c).map((r) => shapeCost(a, r))));
    return bestBaseline(row, h, (b) =>
      row.map((g, i) => chars.map((c, j) => handicap(c) + Math.min(...ref.punct.get(c).map((r, k) => shape[i][j][k] + 0.5 * Math.abs((b - g.y0) / h - r.top) + 0.5 * Math.abs((b - g.y1) / h - r.bottom))))));
  });
  return assign(cost, MAX_COST).map((j, i) => ({ name: j < 0 ? '' : chars[j], cost: j < 0 ? null : cost[i][j] }));
}

/** Badan i/j: semua baris di bawah celah kosong terakhir. */
function withoutDot(g) {
  const rows = new Set(g.runs.map((r) => r.y0));
  let y = g.y1 - 1;
  while (rows.has(y)) y -= 1;
  const runs = g.runs.filter((r) => r.y0 > y);
  return { x0: Math.min(...runs.map((r) => r.x0)), x1: Math.max(...runs.map((r) => r.x1)), y0: y + 1, y1: g.y1, runs, parts: 1 };
}

/** Huruf multilingual. `own` = Map huruf → { glyph, baseline } dari lembar yang sama (boleh kosong). */
export function readMultilingual(rows, h, ref, own) {
  const letters = new Map();
  for (const [dotted, plain] of [['i', 'ı'], ['j', 'ȷ']]) if (own.has(dotted)) own = new Map(own).set(plain, { ...own.get(dotted), glyph: withoutDot(own.get(dotted).glyph) });
  for (const c of new Set([...ACCENTED.map((a) => a.base), ...Object.values(STROKED), ...'AEOaeo', 'ı', 'ȷ'])) {
    const hit = own.get(c);
    if (hit) letters.set(c, toMask(hit.glyph, hit.baseline, h));
    else if (!own.size && ref.letters[0]?.has(c)) letters.set(c, ref.letters[0].base(c));
  }
  const cost = rows.flatMap((row) => {
    const f = row.map((g) => features(g, h));
    const direct = (i, b, c) => Math.min(...(ref.whole.get(c) ?? []).map((r) => shapeCost(f[i], r) + 0.4 * Math.abs((b - row[i].y0) / h - r.top) + 0.4 * Math.abs((b - row[i].y1) / h - r.bottom)), 9);
    return bestBaseline(row, h, (b) =>
      row.map((g, i) => {
        const m = toMask(g, b, h);
        const fit = new Map();
        for (const [c, L] of letters) {
          const at = fitBase(m, L);
          fit.set(c, at.miss < 0.45 ? { miss: at.miss, dx: at.dx, ...residue(m, L, at) } : null);
        }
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
          const r = fit.get({ i: 'ı', j: 'ȷ' }[a.base] ?? a.base);
          if (!r) return 9;
          const low = MARK_BELOW.includes(a.mark);
          const mark = low ? r.below : r.above;
          if (!mark || !ref.marks.has(a.mark)) return 9;
          const extra = low ? r.above : r.below;
          return 1.6 * r.miss + 1.2 * r.inside + 0.7 * Math.min(...ref.marks.get(a.mark).map((x) => shapeCost(mark, x))) + (extra ? 0.5 : 0);
        });
      }), 0.1);
  });
  return assign(cost, MAX_COST).map((j, i) => ({ name: j < 0 ? '' : MULTI_CHARS[j], cost: j < 0 ? null : cost[i][j] }));
}
const ACCENTED_BY = new Map(ACCENTED.map((a) => [a.char, a]));

// ---------------------------------------------------------------------------
// Alternates & ligatur — hanya dibandingkan dengan huruf milik lembar yang sama
// ---------------------------------------------------------------------------
/** Biaya tertinggi agar alternate / ligatur diberi nama. */
const ALT_COST = 0.24;
const LIGA_COST = 0.17;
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
      const one = letters.map((l) => stretchCost(cols, l.cols) + 0.5 * (1 - dot(f.v, l.f.v)) + (f.parts === l.f.parts ? 0 : 0.05) + (/\d/.test(l.c) ? 0.08 : 0));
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
export function readLigatures(rows, h, own) {
  const letters = lettersOf(own, h, /[A-Za-z]/);
  const cols = new Map([...letters].map(([c, m]) => [c, columnsOf(m)]));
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
      if (best.cost > LIGA_COST) return { name: '', cost: best.cost };
      return { name: best.text.length > 1 ? [...best.text].join('_') : `${best.text}.liga`, cost: best.cost };
    });
  });
}
