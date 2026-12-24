/**
 * Template lembar glyph — logika murni: buang latar & garis grid, kenali label karakter di bawah
 * kotak ("caption"), dan pisahkan glyph yang saling menempel.
 */
/** Tebal terbesar (piksel) garis grid pada resolusi lembar. */
const LINE = 4;
/** Garis datar minimal sepanjang ini (× lebar lembar) dianggap tepi grid; `—` tidak pernah sepanjang itu. */
const GRID_WIDTH = 0.08;
/** Alpha di bawah ini = kosong. */
const FAINT = 32;
/** Untuk SVG bertemplate: garis bantu 0,1 pt tergambar sangat pucat & terputus-putus, jadi ikut dibuang. */
export const FAINT_LINES = 64;
/** Warna opak yang menutupi minimal sebagian ini dari lembar = panel latar. */
const PANEL = 0.25;

/**
 * Piksel RGBA lembar → mask 1/0 berisi gambar. Latar = transparan dan/atau warna yang menutupi
 * sebagian besar lembar (panel putih di atas artboard transparan, dst). `faint` = alpha terkecil yang dihitung.
 */
export function sheetMask(data, width, height, faint = FAINT) {
  const n = width * height;
  const counts = new Uint32Array(4096);
  const keyOf = (i) => ((data[i] >> 4) << 8) | ((data[i + 1] >> 4) << 4) | (data[i + 2] >> 4);
  let clear = 0;
  for (let i = 0; i < n * 4; i += 4) {
    if (data[i + 3] < faint) clear += 1;
    else counts[keyOf(i)] += 1;
  }
  const top = counts.indexOf(counts.reduce((a, b) => Math.max(a, b), 0));
  const panel = counts[top] >= (clear ? PANEL * n : 1) ? [top >> 8, (top >> 4) & 15, top & 15].map((v) => v * 17) : null;
  const mask = new Uint8Array(n);
  for (let p = 0, i = 0; p < n; p += 1, i += 4) {
    if (data[i + 3] < faint) continue;
    if (panel && Math.abs(data[i] - panel[0]) + Math.abs(data[i + 1] - panel[1]) + Math.abs(data[i + 2] - panel[2]) <= faint * 2) continue;
    mask[p] = 1;
  }
  return mask;
}

/**
 * Hapus garis grid dari mask (diubah di tempat): garis datar tipis yang sangat panjang, dan garis
 * tegak tipis yang menghubungkan dua garis datar itu. Bagian glyph yang ditimpa garis tetap utuh
 * karena tebalnya melebihi LINE.
 */
export function eraseGrid(mask, width, height) {
  const min = GRID_WIDTH * width;
  const flat = []; // { y, x0, x1 }
  const thin = (x, y) => {
    let a = y;
    let b = y;
    while (a > 0 && y - a <= LINE && mask[(a - 1) * width + x]) a -= 1;
    while (b < height - 1 && b - y <= LINE && mask[(b + 1) * width + x]) b += 1;
    return b - a < LINE;
  };
  for (let y = 0; y < height; y += 1)
    for (let x = 0; x < width; x += 1) {
      if (!mask[y * width + x]) continue;
      const x0 = x;
      while (x < width && mask[y * width + x]) x += 1;
      if (x - x0 < min) continue;
      let hits = 0;
      for (let k = x0; k < x; k += 1) if (thin(k, y)) hits += 1;
      if (hits >= 0.3 * (x - x0)) flat.push({ y, x0, x1: x });
    }
  if (!flat.length) return mask;
  const erase = [];
  for (const f of flat) for (let x = f.x0; x < f.x1; x += 1) if (thin(x, f.y)) erase.push(f.y * width + x);
  // Garis tegak: dari satu garis datar menerus ke garis datar berikutnya.
  const onFlat = new Uint8Array(width * height);
  for (const f of flat) onFlat.fill(1, f.y * width + f.x0, f.y * width + f.x1);
  for (const f of flat)
    for (let x = f.x0; x < f.x1; x += 1) {
      let y = f.y + 1;
      if (y >= height || onFlat[y * width + x] || !mask[y * width + x]) continue;
      while (y < height && mask[y * width + x] && !onFlat[y * width + x]) y += 1;
      if (y >= height || !onFlat[y * width + x] || y - f.y <= 2 * LINE) continue;
      const column = [];
      for (let k = f.y; k <= y; k += 1) {
        let a = x;
        let b = x;
        while (a > 0 && x - a <= LINE && mask[k * width + a - 1]) a -= 1;
        while (b < width - 1 && b - x <= LINE && mask[k * width + b + 1]) b += 1;
        if (b - a < LINE || onFlat[k * width + x]) column.push(k * width + x);
      }
      if (column.length >= 0.2 * (y - f.y)) for (const i of column) if (!onFlat[i] || thinCross(mask, width, height, i)) erase.push(i);
    }
  for (const i of erase) mask[i] = 0;
  // Sisa persilangan: setelah garis tegaknya hilang, titik ini tinggal setipis garis.
  const rest = [];
  for (const f of flat) for (let x = f.x0; x < f.x1; x += 1) if (mask[f.y * width + x] && thin(x, f.y)) rest.push(f.y * width + x);
  for (const i of rest) mask[i] = 0;
  return mask;
}
/** Persilangan garis: piksel diagonal di sekitarnya kosong (bukan bagian dalam glyph). */
function thinCross(mask, width, height, i) {
  const x = i % width;
  const y = (i - x) / width;
  let empty = 0;
  for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const a = x + dx * (LINE + 1);
    const b = y + dy * (LINE + 1);
    if (a < 0 || b < 0 || a >= width || b >= height || !mask[b * width + a]) empty += 1;
  }
  return empty >= 2;
}

/** Kotak kosong bergaris tipis (panduan metrik di samping baris)? */
export function isFrame(s) {
  const w = s.x1 - s.x0;
  const h = s.y1 - s.y0;
  if (!s.runs || s.area > 0.25 * w * h) return false;
  let left = 0;
  let right = 0;
  let top = 0;
  let bottom = 0;
  for (const r of s.runs) {
    if (r.x0 <= s.x0 + 1) left += 1;
    if (r.x1 >= s.x1 - 1) right += 1;
    if (r.y0 <= s.y0 + 1) top = Math.max(top, r.x1 - r.x0);
    if (r.y0 >= s.y1 - 2) bottom = Math.max(bottom, r.x1 - r.x0);
  }
  return left >= 0.95 * h && right >= 0.95 * h && top >= 0.95 * w && bottom >= 0.95 * w;
}

/**
 * Potongan satu elemen <text> → teks utuh. Illustrator memecah kata pada tiap kerning (`UPPE` `R` `C` `ASE`);
 * potongan yang bersambung digabung lagi, sedangkan caption yang berjauhan tetap terpisah.
 * @param pieces [{ text, x (kiri), y, size }] urut dokumen; `x` null = menyambung potongan sebelumnya
 */
export function joinPieces(pieces) {
  const out = [];
  let from = 0; // awal potongan terakhir
  let count = 0;
  for (const { text, x, y, size } of pieces) {
    const last = out.at(-1);
    const dx = x === null ? 0 : x - from;
    if (last && last.y === y && (x === null || (dx >= 0 && dx <= 1.1 * count * size))) last.text += text;
    else out.push({ text, x: x ?? from, y, size });
    from = x ?? from;
    count = (x === null ? count : 0) + [...text].length;
  }
  return out.filter((p) => p.text.trim());
}

/** Minimal label satu karakter sebaris agar dianggap caption kotak. */
const MIN_CAPTIONS = 4;
/**
 * Teks lembar → judul bagian & baris caption.
 * @param items [{ text, x (tengah), y (garis dasar), size }]
 * @returns {{ labels: {text, y}[], captions: { y0, y1, items: { char, x }[] }[] }}
 */
export function splitTexts(items) {
  const rows = [];
  for (const i of items) {
    const row = rows.find((r) => Math.abs(r.y - i.y) < 2);
    if (row) row.items.push(i);
    else rows.push({ y: i.y, items: [i] });
  }
  const labels = [];
  const captions = [];
  for (const { y, items: all } of rows) {
    const single = all.map((i) => ({ char: i.text.trim(), x: i.x, size: i.size })).filter((i) => [...i.char].length === 1).sort((a, b) => a.x - b.x);
    const gaps = single.slice(1).map((s, i) => s.x - single[i].x).sort((a, b) => a - b);
    const size = Math.max(0, ...single.map((s) => s.size));
    const isCaption = single.length >= MIN_CAPTIONS && gaps[Math.floor(gaps.length / 2)] > 1.5 * size;
    if (isCaption) captions.push({ y0: y - size, y1: y, items: single.map(({ char, x }) => ({ char, x })) });
    const rest = isCaption ? all.filter((i) => [...i.text.trim()].length !== 1) : all;
    // Label garis bantu ("Caps Height 700") bisa segaris dengan judul; ukuran hurufnya jauh berbeda.
    const bySize = [];
    for (const i of rest) {
      const same = bySize.find(([f]) => Math.max(f.size, i.size) <= 1.5 * Math.min(f.size, i.size));
      if (same) same.push(i);
      else bySize.push([i]);
    }
    for (const group of bySize) labels.push({ text: group.map((i) => i.text).join(''), y: group[0].y });
  }
  return { labels, captions };
}

/** Pasangkan tiap baris caption dengan baris glyph terdekat (paling jauh 1,5 tinggi huruf). */
export function matchCaptions(lines, captions, h) {
  const out = new Map();
  for (const c of captions) {
    let best = null;
    for (const line of lines) {
      const y0 = Math.min(...line.map((g) => g.y0));
      const y1 = Math.max(...line.map((g) => g.y1));
      const gap = Math.max(c.y0 - y1, y0 - c.y1, 0);
      if (gap <= 1.5 * h && (!best || gap < best.gap)) best = { line, gap };
    }
    if (best && best.gap < (out.get(best.line)?.gap ?? Infinity)) out.set(best.line, { gap: best.gap, items: c.items });
  }
  return new Map([...out].map(([line, c]) => [line, c.items]));
}

const overlapX = (a, b) => (Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) / Math.min(a.x1 - a.x0, b.x1 - b.x0);
function byRow(runs) {
  const rows = new Map();
  for (const r of runs) rows.set(r.y0, [...(rows.get(r.y0) ?? []), r]);
  return rows;
}
/** Bagian `shape` yang tertutup path `p`, atau null. */
function common(shape, p) {
  if (p.x1 <= shape.x0 || p.x0 >= shape.x1 || p.y1 <= shape.y0 || p.y0 >= shape.y1) return null;
  const rows = (p.rows ??= byRow(p.runs));
  const runs = [];
  for (const r of shape.runs)
    for (const q of rows.get(r.y0) ?? []) {
      const x0 = Math.max(r.x0, q.x0);
      const x1 = Math.min(r.x1, q.x1);
      if (x1 > x0) runs.push({ x0, x1, y0: r.y0, y1: r.y0 + 1, area: x1 - x0 });
    }
  if (!runs.length) return null;
  const box = { x0: Infinity, y0: Infinity, x1: 0, y1: 0, area: 0, parts: 1, runs };
  for (const r of runs) {
    box.x0 = Math.min(box.x0, r.x0);
    box.x1 = Math.max(box.x1, r.x1);
    box.y0 = Math.min(box.y0, r.y0);
    box.y1 = Math.max(box.y1, r.y1);
    box.area += r.area;
  }
  return box;
}
/**
 * Bentuk yang menempel tetapi digambar sebagai beberapa path berdampingan (A–B tanpa celah) →
 * satu bentuk per path. Path yang bertumpuk (aksen, potongan huruf) tetap menyatu.
 * @param paths bentuk tiap path terisi pada dokumen, satuan sama dengan `shape`
 * @param marks true = aksen yang bersentuhan (í î) juga dipisah
 */
export function splitTouching(shape, paths, h, merge, marks = false) {
  if (shape.x1 - shape.x0 < (marks ? 0.5 : 1.2) * h) return [shape];
  const pieces = paths.map((p) => common(shape, p)).filter((p) => p && p.area >= 0.05 * shape.area);
  const groups = [];
  for (const p of pieces.sort((a, b) => b.area - a.area)) {
    const hit = groups.findIndex((g) => overlapX(g, p) >= 0.5);
    if (hit < 0) groups.push(p);
    else groups[hit] = merge(groups[hit], p);
  }
  // Potongan pendek (lingkaran `‰`) adalah bagian tanda, bukan glyph tersendiri.
  if (groups.length < 2 || (!marks && groups.some((g) => g.y1 - g.y0 < 0.5 * h)) || groups.reduce((s, g) => s + g.area, 0) < 0.9 * shape.area) return [shape];
  return groups.map((g) => ({ ...g, parts: 1 }));
}
