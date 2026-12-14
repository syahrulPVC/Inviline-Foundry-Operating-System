/**
 * Generator Copy Marketing — logika bersama browser + server.
 *
 * Dipakai oleh:
 *  - `server/generateCopy.js` (endpoint `/api/generate-copy`) → menyusun prompt
 *    Claude dan fallback bila `ANTHROPIC_API_KEY` kosong / panggilan API gagal.
 *  - `src/modules/MarketingKit.jsx` → menyusun konteks font yang dikirim ke server,
 *    dan fallback lokal bila endpoint tidak bisa dijangkau (mis. `vite preview`).
 *
 * Modul ini murni data → data: TIDAK boleh mengimpor apa pun yang khusus browser
 * (storage, React) maupun kunci rahasia.
 */

export const BRAND = {
  name: 'Inviline',
  site: 'Inviline.co',
  url: 'https://inviline.co',
};

/** Lima field output generator (urutan = urutan tampil di panel). */
export const COPY_FIELDS = ['listing_title', 'description', 'caption', 'included', 'alt_text'];

export const LIMITS = {
  listing_title: 80,
  description: 2500,
  caption: 2200,
  hashtags: 30,
  included_items: 12,
  alt_text: 250,
};

/** Jumlah draf maksimum yang disimpan per kit (`marketing_kits.copy_drafts`, terbaru di depan). */
export const MAX_DRAFTS = 10;

const str = (v, max = 400) => (typeof v === 'string' ? v.trim().slice(0, max) : v == null ? null : String(v).slice(0, max));
const strList = (v, maxItems = 40, maxLen = 80) =>
  Array.isArray(v) ? v.map((x) => str(x, maxLen)).filter(Boolean).slice(0, maxItems) : [];
const uniq = (arr) => [...new Set(arr.filter(Boolean))];

/**
 * Konteks lengkap font untuk generator — dibangun di browser dari record `fonts`
 * + `marketing_kits.tech_facts`, lalu disanitasi ulang di server (`sanitizeContext`).
 */
export function buildCopyContext(font, kit) {
  const facts = kit?.tech_facts ?? {};
  const styles = font?.styles ?? [];
  const formats = uniq([...styles.map((s) => s.format), facts.file_format].map((f) => (f ? String(f).toUpperCase() : null)));
  return sanitizeContext({
    tracking_code: font?.tracking_code,
    name: font?.name,
    family_name: font?.family_name ?? facts.family ?? font?.name,
    category: font?.category,
    mood_tags: font?.mood_tags ?? [],
    description: font?.description,
    designer: font?.designer,
    version: facts.version ?? font?.current_version,
    style_count: styles.length || (facts.family_styles ?? []).length || 1,
    family_styles: styles.length ? styles.map((s) => s.name) : facts.family_styles ?? [],
    style_details: styles.map((s) => ({ name: s.name, weight: s.weight ?? null, italic: !!s.italic, width: s.width ?? null, tags: s.tags ?? [], format: s.format ?? null })),
    file_formats: formats,
    glyph_count: facts.glyph_count,
    outline: facts.outline,
    upm: facts.upm,
    is_variable: !!facts.is_variable,
    variable_axes: (facts.variable_axes ?? []).map((a) => ({ tag: a.tag, min: a.min, max: a.max })),
    required_coverage_percent: facts.required_coverage_percent,
    language_support: facts.language_support ?? [],
    opentype_features: (facts.opentype_features ?? []).map((f) => ({ tag: f.tag, label: f.label })),
    has_ligatures: !!facts.has_ligatures,
    has_contextual_alternates: !!facts.has_contextual_alternates,
    has_swashes: !!facts.has_swashes,
    stylistic_sets: facts.stylistic_sets ?? [],
    has_kerning: !!facts.has_kerning,
    qc_status: facts.qc_status,
    license: {
      embedded_license: facts.license ?? null,
      license_url: facts.license_url ?? null,
      seller: BRAND.site,
      seller_url: BRAND.url,
    },
    live_channels: (font?.channels ?? []).filter((c) => c.status === 'LIVE').map((c) => c.name),
  });
}

/** Normalisasi + batas ukuran konteks (dipanggil ulang di server: input tidak dipercaya). */
export function sanitizeContext(raw) {
  const c = raw && typeof raw === 'object' ? raw : {};
  const lic = c.license && typeof c.license === 'object' ? c.license : {};
  const num = (v) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : null);
  return {
    tracking_code: str(c.tracking_code, 40),
    name: str(c.name, 120) || 'Untitled Font',
    family_name: str(c.family_name, 120),
    category: str(c.category, 60),
    mood_tags: strList(c.mood_tags, 20, 40),
    description: str(c.description, 1200),
    designer: str(c.designer, 120),
    version: str(c.version, 20),
    style_count: num(c.style_count) ?? 1,
    family_styles: strList(c.family_styles, 60, 60),
    style_details: Array.isArray(c.style_details)
      ? c.style_details.slice(0, 60).map((s) => ({
          name: str(s?.name, 60),
          weight: num(s?.weight),
          italic: !!s?.italic,
          width: str(s?.width, 30),
          tags: strList(s?.tags, 8, 30),
          format: str(s?.format, 10),
        }))
      : [],
    file_formats: strList(c.file_formats, 5, 10),
    glyph_count: num(c.glyph_count),
    outline: str(c.outline, 20),
    upm: num(c.upm),
    is_variable: !!c.is_variable,
    variable_axes: Array.isArray(c.variable_axes) ? c.variable_axes.slice(0, 10).map((a) => ({ tag: str(a?.tag, 8), min: num(a?.min), max: num(a?.max) })) : [],
    required_coverage_percent: num(c.required_coverage_percent),
    language_support: strList(c.language_support, 30, 40),
    opentype_features: Array.isArray(c.opentype_features) ? c.opentype_features.slice(0, 60).map((f) => ({ tag: str(f?.tag, 8), label: str(f?.label, 60) })) : [],
    has_ligatures: !!c.has_ligatures,
    has_contextual_alternates: !!c.has_contextual_alternates,
    has_swashes: !!c.has_swashes,
    stylistic_sets: strList(c.stylistic_sets, 20, 8),
    has_kerning: !!c.has_kerning,
    qc_status: str(c.qc_status, 20),
    license: {
      embedded_license: str(lic.embedded_license, 400),
      license_url: str(lic.license_url, 300),
      seller: BRAND.site,
      seller_url: BRAND.url,
    },
    live_channels: strList(c.live_channels, 20, 60),
  };
}

/** Rapikan & tegakkan batas output (dipakai untuk hasil Claude maupun fallback). */
export function normalizeCopy(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  let title = str(r.listing_title, 400) ?? '';
  if (title.length > LIMITS.listing_title) {
    const cut = title.slice(0, LIMITS.listing_title + 1);
    const at = Math.max(cut.lastIndexOf(' '), cut.lastIndexOf(' - '), cut.lastIndexOf(' | '));
    title = (at > 40 ? cut.slice(0, at) : title.slice(0, LIMITS.listing_title)).replace(/[\s|,–-]+$/, '');
  }
  const hashtags = uniq(
    strList(r.hashtags, 60, 60)
      .map((h) => '#' + h.replace(/^#+/, '').replace(/[^\p{L}\p{N}_]/gu, ''))
      .filter((h) => h.length > 1),
  ).slice(0, LIMITS.hashtags);
  return {
    listing_title: title,
    description: str(r.description, LIMITS.description) ?? '',
    caption: str(r.caption, LIMITS.caption) ?? '',
    hashtags,
    included: strList(r.included, LIMITS.included_items, 200),
    alt_text: str(r.alt_text, LIMITS.alt_text) ?? '',
  };
}

/** Teks caption lengkap (caption + hashtag) untuk ditampilkan/disalin. */
export const captionWithHashtags = (copy) => [copy.caption, copy.hashtags?.join(' ')].filter(Boolean).join('\n\n');

/* ------------------------------------------------------------------------- */
/*  Fallback: generator terstruktur lokal (tanpa AI)                          */
/* ------------------------------------------------------------------------- */

const LANG_LABEL = {
  basic_latin: 'Basic Latin',
  latin1: 'Western European (Latin-1)',
  latin_1: 'Western European (Latin-1)',
  latin_ext_a: 'Central & Eastern European (Latin Extended-A)',
  latin_ext: 'Latin Extended',
  vietnamese: 'Vietnamese',
  cyrillic: 'Cyrillic',
  greek: 'Greek',
};
const langLabel = (id) => LANG_LABEL[id] ?? String(id).replace(/_/g, ' ');
const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const listJoin = (arr) => (arr.length <= 1 ? arr.join('') : `${arr.slice(0, -1).join(', ')} & ${arr[arr.length - 1]}`);
const tagify = (s) => String(s).replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();

/**
 * Draf copy terstruktur dari fakta teknis (deterministik, tanpa API).
 * Bahasa output selalu Inggris — bahasa standar listing Creative Market / Etsy.
 */
export function generateFallbackCopy(rawCtx) {
  const c = sanitizeContext(rawCtx);
  const name = c.family_name || c.name;
  const category = c.category ? cap(c.category) : 'Display';
  const moods = c.mood_tags.slice(0, 3).map(cap);
  const formats = c.file_formats; // bisa kosong → topik format dilewati (jangan mengarang)
  const styleCount = Math.max(c.style_count, c.family_styles.length, 1);
  const langs = c.language_support.map(langLabel);
  const otTags = c.opentype_features.map((f) => f.tag);

  const extras = [];
  if (c.has_ligatures) extras.push('Ligatures');
  if (c.has_contextual_alternates) extras.push('Alternates');
  if (c.has_swashes) extras.push('Swashes');
  const titleParts = [`${name} – ${moods[0] ? `${moods[0]} ` : ''}${category} Font`, styleCount > 1 ? `${styleCount} Styles` : null, extras[0] ?? null, formats.join(' ') || null].filter(Boolean);
  const listing_title = titleParts.join(' | ');

  const featureSentences = [];
  if (c.has_contextual_alternates) featureSentences.push('contextual alternates (calt) that keep every word looking natural and hand-made');
  if (c.has_ligatures) featureSentences.push('ligatures for smooth letter connections');
  if (c.has_swashes) featureSentences.push('swash alternates for expressive beginnings and endings');
  if (c.stylistic_sets.length) featureSentences.push(`${c.stylistic_sets.length} stylistic set${c.stylistic_sets.length > 1 ? 's' : ''} (${c.stylistic_sets.join(', ')})`);
  if (c.has_kerning) featureSentences.push('professional kerning for balanced spacing');

  const intro = `Meet ${name}, a ${moods.length ? `${listJoin(moods.map((m) => m.toLowerCase()))} ` : ''}${category.toLowerCase()} typeface by ${BRAND.name}${styleCount > 1 ? `, crafted as a ${styleCount}-style family` : ''}.`;
  const body = c.description ? ` ${c.description}` : ` Designed for branding, logos, packaging, social media graphics, invitations and editorial headlines.`;
  const description = [
    intro + body,
    featureSentences.length ? `Thoughtful OpenType features are built in: ${listJoin(featureSentences)}.` : null,
    [
      'Technical details:',
      `• ${styleCount} style${styleCount > 1 ? 's' : ''}${c.family_styles.length ? `: ${c.family_styles.join(', ')}` : ''}`,
      c.glyph_count ? `• ${c.glyph_count} glyphs per style` : null,
      formats.length ? `• File formats: ${formats.join(', ')}` : null,
      c.is_variable && c.variable_axes.length ? `• Variable font axes: ${c.variable_axes.map((a) => `${a.tag} ${a.min}–${a.max}`).join(', ')}` : null,
      otTags.length ? `• OpenType features: ${otTags.join(', ')}` : null,
      langs.length ? `• Language support: ${langs.join(', ')}${c.required_coverage_percent != null ? ` (${c.required_coverage_percent}% required character coverage)` : ''}` : null,
      c.version ? `• Version ${c.version}` : null,
    ]
      .filter(Boolean)
      .join('\n'),
    `Works in Adobe Illustrator, Photoshop, InDesign, Canva (upload), Procreate, Cricut Design Space, Microsoft Word and more. To access alternates and ligatures, use an OpenType-savvy app or a glyph panel.`,
    `License: please review the license included in the download${c.license.license_url ? ` (${c.license.license_url})` : ''} before commercial use. Extended licenses and support are available at ${BRAND.site}.`,
  ]
    .filter(Boolean)
    .join('\n\n');

  const caption = [
    `✨ New from ${BRAND.name}: ${name}!`,
    `A ${moods.length ? `${listJoin(moods.map((m) => m.toLowerCase()))} ` : ''}${category.toLowerCase()} font${styleCount > 1 ? ` with ${styleCount} styles` : ''}${c.glyph_count ? ` and ${c.glyph_count} glyphs` : ''}${extras.length ? ` — ${listJoin(extras.map((e) => e.toLowerCase()))} included` : ''}.`,
    `Perfect for logos, branding, packaging and social posts.${formats.length ? ` ${formats.join(' / ')} ready.` : ''}`,
    `🔗 Get it at ${BRAND.site} (link in bio).`,
  ].join('\n');

  const hashtags = uniq([
    tagify(name),
    `${tagify(category)}font`,
    ...c.mood_tags.slice(0, 4).map((m) => `${tagify(m)}font`),
    'fonts',
    'typography',
    'typeface',
    'fontdesign',
    'lettering',
    'graphicdesign',
    'branding',
    'logodesign',
    'creativemarket',
    'etsyfonts',
    'inviline',
  ]).filter((h) => h.length > 1);

  const included = [
    formats.length ? `${name} font in ${formats.join(', ')} format${formats.length > 1 ? 's' : ''}` : `${name} font files`,
    styleCount > 1 ? `${styleCount} styles: ${c.family_styles.join(', ') || `${styleCount} family members`}` : `1 style${c.family_styles[0] ? ` (${c.family_styles[0]})` : ''}`,
    c.glyph_count ? `${c.glyph_count} glyphs incl. uppercase, lowercase, numerals & punctuation` : 'Uppercase, lowercase, numerals & punctuation',
    otTags.length ? `OpenType features: ${otTags.join(', ')}` : null,
    langs.length ? `Multilingual support: ${langs.join(', ')}` : null,
    c.is_variable ? 'Variable font file' : null,
    `License document from ${BRAND.site}`,
  ].filter(Boolean);

  const alt_text = `Font specimen for ${name}, a ${moods[0] ? `${moods[0].toLowerCase()} ` : ''}${category.toLowerCase()} typeface by ${BRAND.name}, showing the name "${name}" set large with sample letters and numerals${c.family_styles.length > 1 ? ` across ${c.family_styles.length} styles` : ''}.`;

  return normalizeCopy({ listing_title, description, caption, hashtags, included, alt_text });
}

/** Satu entri `marketing_kits.copy_drafts` — bentuk yang disimpan & disinkron Realtime. */
export function buildDraftEntry({ id, copy, source, model = null, reason = null, by = null, role = null, at = new Date().toISOString() }) {
  return {
    id,
    created_at: at,
    source, // 'claude' | 'fallback'
    model,
    reason, // alasan fallback (NOT_CONFIGURED | API_ERROR | ...), null bila Claude
    created_by: by,
    created_by_role: role,
    fields: normalizeCopy(copy),
  };
}
