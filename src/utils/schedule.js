/**
 * Logika jadwal Smart Foundry (murni, `today` bisa disuntik untuk tes).
 * Menilai status QC terhadap tanggal rilis target per font.
 */
export const SCHEDULE_HEALTH = ['LAUNCHED', 'OVERDUE', 'BLOCKED', 'AT_RISK', 'ON_TRACK', 'NO_DATE'];
export const AT_RISK_DAYS = 14;

const DAY = 86400000;
export const parseDate = (s) => (s ? new Date(`${s}T00:00:00`) : null);
export const daysBetween = (a, b) => Math.round((parseDate(b) - parseDate(a)) / DAY);
export const toIso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Status QC gabungan dari style family (fallback ke release terbaru). */
export function familyQcStatus(font, releases = []) {
  const statuses = (font.styles ?? []).map((s) => s.xray_status).filter(Boolean);
  if (statuses.length) return statuses.includes('FAIL') ? 'FAIL' : 'PASS';
  const latest = releases.find((r) => r.id === font.latest_release_id);
  return latest?.xray_status ?? null;
}

/**
 * @returns {{ health: string, days_to_launch: number|null, qc: string|null, qc_late: boolean }}
 */
export function scheduleHealth(font, releases = [], today = toIso(new Date())) {
  const launch = font.schedule?.target_launch_date ?? null;
  const qc = familyQcStatus(font, releases);
  const qcDate = font.schedule?.qc_pass_date ?? null;
  const days = launch ? daysBetween(today, launch) : null;
  const qcLate = Boolean(launch && qcDate && qcDate > launch);
  let health;
  if (font.stage_status === 'PUBLISHED') health = 'LAUNCHED';
  else if (!launch) health = 'NO_DATE';
  else if (days < 0) health = 'OVERDUE';
  else if (qc === 'FAIL' || font.stage_status === 'NEEDS_FIX') health = 'BLOCKED';
  else if (qc !== 'PASS' && days <= AT_RISK_DAYS) health = 'AT_RISK';
  else health = 'ON_TRACK';
  return { health, days_to_launch: days, qc, qc_late: qcLate };
}

/** Semua event kalender (jadwal font + tanggal per kanal). */
export function collectEvents(fonts) {
  const events = [];
  for (const f of fonts) {
    const s = f.schedule ?? {};
    for (const key of ['target_launch_date', 'qc_pass_date', 'update_date']) {
      if (s[key]) events.push({ id: `${f.id}:${key}`, date: s[key], kind: key, font: f, field: { type: 'schedule', key } });
    }
    for (const ch of f.channels ?? []) {
      if (ch.scheduled_date) events.push({ id: `${f.id}:${ch.id}:s`, date: ch.scheduled_date, kind: 'channel_scheduled', font: f, channel: ch, field: { type: 'channel', id: ch.id, key: 'scheduled_date' } });
      if (ch.live_date) events.push({ id: `${f.id}:${ch.id}:l`, date: ch.live_date, kind: 'channel_live', font: f, channel: ch, field: { type: 'channel', id: ch.id, key: 'live_date' } });
    }
  }
  return events.sort((a, b) => a.date.localeCompare(b.date));
}
