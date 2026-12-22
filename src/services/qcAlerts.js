/**
 * qcAlerts — deduplikasi alert QC untuk tampilan Shared Notes (murni data → data).
 * Setiap upload yang FAIL membuat catatan baru, sehingga masalah yang sama berulang. Di sini
 * aturan yang sama untuk (kode font, style, rule) hanya muncul sekali, dengan detail terbaru.
 * Data tersimpan tidak diubah.
 */

/**
 * @param {object[]} notes  catatan terurut terbaru → terlama
 * @param {(fontId: string) => string|undefined} codeOf  kode font saat ini (bisa berganti sejak alert dibuat)
 * @returns {{ key: string, note: object, notes: object[], rules: { rule: string, error: object, version: string, count: number }[]|null }[]}
 *   `note` = catatan terbaru; `notes` = semua catatan yang digabung; `rules` null untuk catatan biasa.
 */
export function groupQcAlerts(notes, codeOf = () => undefined) {
  const groups = new Map();
  for (const note of notes) {
    const sys = note.system;
    if (sys?.kind !== 'XRAY_FAIL') {
      groups.set(note.id, { key: note.id, note, notes: [note], rules: null });
      continue;
    }
    // Alert selesai & terbuka tidak digabung: masalah yang muncul lagi harus tetap terlihat.
    const code = (note.font_id && codeOf(note.font_id)) || sys.tracking_code;
    const key = JSON.stringify([code, (sys.style_name ?? '').trim().toLowerCase(), !!note.resolved]);
    let group = groups.get(key);
    if (!group) groups.set(key, (group = { key, note, notes: [], rules: [] }));
    group.notes.push(note);
    const seen = new Set(); // satu upload dihitung sekali per rule
    for (const error of sys.errors ?? []) {
      const rule = error.code ?? error.message;
      if (seen.has(rule)) continue;
      seen.add(rule);
      const known = group.rules.find((r) => r.rule === rule);
      if (known) known.count += 1;
      else group.rules.push({ rule, error, version: sys.version, count: 1 });
    }
  }
  return [...groups.values()];
}

/** Alert QC terbuka setelah deduplikasi, terbaru dulu — sama dengan kartu yang tampil di Shared Notes. */
export function openQcAlerts(notes, fonts) {
  const codes = new Map(fonts.map((f) => [f.id, f.tracking_code]));
  const open = notes.filter((n) => n.type === 'QC_ALERT' && !n.resolved).sort((a, b) => b.created_at.localeCompare(a.created_at));
  return groupQcAlerts(open, (id) => codes.get(id));
}

/**
 * Pecah teks berisi daftar Unicode panjang ("A (U+0041), B (U+0042), …") setelah `max` entri.
 * @returns {{ head: string, tail: string, hidden: number }}  hidden = jumlah entri di `tail`
 */
export function splitUnicodeDetail(text, max = 6) {
  const hits = [...String(text ?? '').matchAll(/U\+[0-9A-F]{4,6}\)?/gi)];
  if (hits.length <= max) return { head: text, tail: '', hidden: 0 };
  const cut = hits[max - 1].index + hits[max - 1][0].length;
  return { head: text.slice(0, cut), tail: text.slice(cut), hidden: hits.length - max };
}
