/**
 * Preset kanal distribusi & showcase per font. Dipakai saat font dibuat
 * dan saat migrasi skema v1 → v2. Kanal custom boleh ditambahkan per font.
 */
export const CHANNEL_GROUPS = ['MARKETPLACE', 'SHOWCASE'];
export const CHANNEL_STATUS = ['NOT_STARTED', 'IN_PROGRESS', 'SCHEDULED', 'LIVE', 'PAUSED'];

export const CHANNEL_PRESETS = [
  { key: 'creative_market', name: 'Creative Market', group: 'MARKETPLACE', url_hint: 'https://creativemarket.com/' },
  { key: 'creative_fabrica', name: 'Creative Fabrica', group: 'MARKETPLACE', url_hint: 'https://www.creativefabrica.com/' },
  { key: 'gumroad', name: 'Gumroad', group: 'MARKETPLACE', url_hint: 'https://gumroad.com/' },
  { key: 'envato_elements', name: 'Envato Elements', group: 'MARKETPLACE', url_hint: 'https://elements.envato.com/' },
  { key: 'myfonts', name: 'MyFonts', group: 'MARKETPLACE', url_hint: 'https://www.myfonts.com/' },
  { key: 'inviline_web', name: 'Website Inviline', group: 'MARKETPLACE', url_hint: '' },
  { key: 'behance', name: 'Behance', group: 'SHOWCASE', url_hint: 'https://www.behance.net/' },
  { key: 'instagram', name: 'Instagram', group: 'SHOWCASE', url_hint: 'https://www.instagram.com/' },
  { key: 'pinterest', name: 'Pinterest', group: 'SHOWCASE', url_hint: 'https://www.pinterest.com/' },
];

let counter = 0;
export function channelId() {
  counter += 1;
  return `ch_${Date.now().toString(36)}${counter.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export function makeChannel(fields = {}) {
  return {
    id: fields.id ?? channelId(),
    preset_key: null,
    name: '',
    group: 'MARKETPLACE',
    status: 'NOT_STARTED',
    scheduled_date: null,
    live_date: null,
    url: '',
    sku: '',
    notes: '',
    ...fields,
  };
}

/** Kanal preset lengkap untuk font baru (id stabil per font bila prefix diberikan). */
export function presetChannels(prefix = null) {
  return CHANNEL_PRESETS.map((p) =>
    makeChannel({ id: prefix ? `${prefix}_${p.key}` : undefined, preset_key: p.key, name: p.name, group: p.group }),
  );
}
