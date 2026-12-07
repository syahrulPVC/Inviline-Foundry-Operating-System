/**
 * Menurunkan "fakta teknis" marketing dari ringkasan X-Ray (+ style family).
 * Murni fungsi data → data, siap dipakai generator copy AI di Fase 3.
 * Kalimat bullet dibuat saat render (buildFactBullets) agar ikut bahasa UI.
 */
export function cleanVersion(v) {
  if (!v) return null;
  const m = /(\d+\.\d+)/.exec(v);
  return m ? m[1] : v;
}

export function buildTechFacts(summary, font) {
  if (!summary) return null;
  const { metadata: md, coverage, features, metrics } = summary;
  const featureTags = features.list.map((f) => f.tag);
  const languages = ['basic_latin'];
  for (const g of coverage.informational) if (g.coverage >= 95) languages.push(g.id);

  return {
    family: md.family ?? font?.name ?? null,
    style: summary.style?.name ?? md.subfamily,
    family_styles: (font?.styles ?? []).map((s) => s.name),
    version: cleanVersion(md.version),
    file_format: summary.file.format,
    outline: md.outline_format,
    glyph_count: md.glyph_count,
    upm: md.upm,
    is_variable: md.is_variable,
    variable_axes: md.variable_axes,
    required_coverage_percent: coverage.percent,
    language_support: languages,
    opentype_features: features.list.map((f) => ({ tag: f.tag, label: f.label })),
    has_ligatures: featureTags.some((t) => ['liga', 'dlig', 'rlig'].includes(t)),
    has_contextual_alternates: featureTags.includes('calt'),
    has_swashes: featureTags.includes('swsh'),
    stylistic_sets: featureTags.filter((t) => /^ss\d\d$/.test(t)),
    has_kerning: features.has_kerning,
    x_height_ratio: metrics.x_height && metrics.cap_height ? Math.round((metrics.x_height / metrics.cap_height) * 100) / 100 : null,
    license: md.license ?? null,
    license_url: md.license_url ?? null,
    qc_status: summary.status,
  };
}

/** Kalimat fakta untuk ditampilkan; `t` = fungsi terjemahan aktif. */
export function buildFactBullets(facts, t, styles = facts.family_styles ?? []) {
  const b = [];
  if (styles.length) b.push(t('facts.family', { count: styles.length, list: styles.join(', ') }));
  b.push(t('facts.glyphs', { count: facts.glyph_count, format: facts.file_format, outline: facts.outline, variable: facts.is_variable ? t('facts.variable_suffix') : '' }));
  b.push(t('facts.coverage', { percent: facts.required_coverage_percent, languages: facts.language_support.map((l) => coverageLabel(l, t)).join(', ') }));
  if (facts.has_ligatures) b.push(t('facts.ligatures'));
  if (facts.has_contextual_alternates) b.push(t('facts.calt'));
  if (facts.has_swashes) b.push(t('facts.swsh'));
  if (facts.stylistic_sets.length) b.push(t('facts.ss', { count: facts.stylistic_sets.length, list: facts.stylistic_sets.join(', ') }));
  if (facts.has_kerning) b.push(t('facts.kerning'));
  if (facts.is_variable) b.push(t('facts.axes', { list: facts.variable_axes.map((a) => `${a.tag} ${a.min}–${a.max}`).join(', ') }));
  return b;
}

/** Label coverage; data v1 menyimpan teks bebas → tampilkan apa adanya. */
export function coverageLabel(id, t) {
  const key = `coverage.${id}`;
  const out = t(key);
  return out === key ? id : out;
}
