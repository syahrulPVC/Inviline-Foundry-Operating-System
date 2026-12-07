/**
 * Menurunkan "fakta teknis" marketing dari ringkasan X-Ray.
 * Murni fungsi data → data, siap dipakai generator copy AI di Fase 3.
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
  const stylisticSets = featureTags.filter((t) => /^ss\d\d$/.test(t));
  const languages = ['Basic Latin (A–Z, a–z, 0–9)'];
  for (const g of coverage.informational) if (g.coverage >= 95) languages.push(g.label);

  const facts = {
    family: md.family ?? font?.name ?? null,
    style: md.subfamily,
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
    stylistic_sets: stylisticSets,
    has_kerning: features.has_kerning,
    x_height_ratio: metrics.x_height && metrics.cap_height ? Math.round((metrics.x_height / metrics.cap_height) * 100) / 100 : null,
    qc_status: summary.status,
  };

  const bullets = [];
  bullets.push(`${facts.glyph_count} glyph${facts.is_variable ? ' · Variable font' : ''} dalam format ${facts.file_format} (${facts.outline} outlines)`);
  bullets.push(`Kelengkapan karakter wajib ${facts.required_coverage_percent}% — ${languages.join(', ')}`);
  if (facts.has_ligatures) bullets.push('Dilengkapi ligatur (liga/dlig)');
  if (facts.has_contextual_alternates) bullets.push('Contextual alternates (calt) untuk tulisan lebih natural');
  if (facts.has_swashes) bullets.push('Swash alternates (swsh)');
  if (stylisticSets.length) bullets.push(`${stylisticSets.length} stylistic set (${stylisticSets.join(', ')})`);
  if (facts.has_kerning) bullets.push('Kerning profesional (GPOS)');
  if (facts.is_variable) bullets.push(`Sumbu variable: ${md.variable_axes.map((a) => `${a.tag} ${a.min}–${a.max}`).join(', ')}`);
  facts.bullets = bullets;
  return facts;
}
