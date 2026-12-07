import { FileSpreadsheet, Activity, AlertTriangle, ArrowRight, Cpu, UploadCloud } from 'lucide-react';
import { useEntity } from '../hooks/useStore.js';
import { STAGE_STATUS, STYLE_CATEGORIES, ENTITIES } from '../data/schema.js';
import { PageHeader, Card, Stat, StageBadge, STAGE_META, PhaseBadge, QcBadge, cx, fmtDateTime } from '../components/ui.jsx';
import UploadXrayButton from '../components/UploadXrayButton.jsx';

export default function ControlRoom({ navigate }) {
  const fonts = useEntity('fonts');
  const releases = useEntity('font_releases_and_xray');
  const notes = useEntity('handover_notes');
  const jobs = useEntity('jobs');

  const byStage = Object.fromEntries(STAGE_STATUS.map((s) => [s, fonts.filter((f) => f.stage_status === s)]));
  const xrayed = releases.filter((r) => r.source === 'UPLOAD');
  const passRate = xrayed.length ? Math.round((xrayed.filter((r) => r.xray_status === 'PASS').length / xrayed.length) * 100) : null;
  const openAlerts = notes.filter((n) => n.type === 'QC_ALERT' && !n.resolved);
  const recentJobs = [...jobs].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 6);

  return (
    <div>
      <PageHeader
        index={1}
        title="Control Room & Analytics"
        subtitle="Ringkasan lini produksi font Inviline saat ini."
        actions={<UploadXrayButton onDone={(f) => navigate('catalog', f.id)} />}
      />
      <div className="space-y-6 p-8">
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
          <Stat label="Total font di katalog" value={fonts.length} hint={`${fonts.filter((f) => f.has_binary).length} dengan file asli`} />
          <Stat label="Published" value={byStage.PUBLISHED.length} tone="emerald" />
          <Stat label="Butuh perbaikan" value={byStage.NEEDS_FIX.length} tone="rose" />
          <Stat label="X-Ray pass rate" value={passRate == null ? '—' : `${passRate}%`} hint={`${xrayed.length} X-Ray dari upload`} tone="sky" />
          <Stat label="Alert QC terbuka" value={openAlerts.length} tone={openAlerts.length ? 'amber' : 'zinc'} />
        </div>

        {/* Pipeline board */}
        <Card title="Lini Produksi (stage pipeline)" icon={Activity} bodyClassName="p-0">
          <div className="flex h-2 overflow-hidden">
            {STAGE_STATUS.map((s) => (
              <div key={s} className={STAGE_META[s].dot} style={{ width: `${fonts.length ? (byStage[s].length / fonts.length) * 100 : 0}%` }} />
            ))}
          </div>
          <div className="grid grid-cols-1 divide-y divide-zinc-100 md:grid-cols-5 md:divide-x md:divide-y-0">
            {STAGE_STATUS.map((s) => (
              <div key={s} className="min-h-40 p-3">
                <div className="mb-2 flex items-center justify-between">
                  <StageBadge status={s} />
                  <span className="font-mono text-xs text-zinc-400">{byStage[s].length}</span>
                </div>
                <div className="space-y-1.5">
                  {byStage[s].map((f) => (
                    <button key={f.id} onClick={() => navigate('catalog', f.id)} className="w-full rounded-md border border-zinc-200 bg-white px-2.5 py-2 text-left hover:border-zinc-400">
                      <p className="font-mono text-[10px] text-zinc-400">
                        {f.tracking_code} · {f.category}
                      </p>
                      <p className="truncate text-xs font-semibold">{f.name}</p>
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </Card>

        <div className="grid gap-6 lg:grid-cols-3">
          <Card title="Komposisi kategori">
            <div className="space-y-2.5">
              {STYLE_CATEGORIES.map((c) => {
                const n = fonts.filter((f) => f.category === c).length;
                return (
                  <div key={c} className="flex items-center gap-3 text-xs">
                    <span className="w-16 text-zinc-600">{c}</span>
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-zinc-100">
                      <div className="h-full rounded-full bg-zinc-800" style={{ width: `${fonts.length ? (n / fonts.length) * 100 : 0}%` }} />
                    </div>
                    <span className="w-6 text-right font-mono">{n}</span>
                  </div>
                );
              })}
            </div>
          </Card>

          <Card
            title="Alert QC terbuka"
            icon={AlertTriangle}
            actions={
              <button onClick={() => navigate('notes')} className="flex items-center gap-1 text-xs text-zinc-500 hover:text-zinc-900">
                Semua <ArrowRight className="size-3" />
              </button>
            }
          >
            {openAlerts.length ? (
              <ul className="space-y-2">
                {openAlerts.slice(0, 4).map((n) => {
                  const f = fonts.find((x) => x.id === n.font_id);
                  return (
                    <li key={n.id} className="rounded-md bg-rose-50 px-3 py-2 text-xs">
                      <p className="font-semibold text-rose-800">{f ? `${f.tracking_code} · ${f.name}` : 'Umum'}</p>
                      <p className="mt-0.5 line-clamp-2 whitespace-pre-line text-rose-700">{n.body}</p>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="text-xs text-zinc-500">Tidak ada alert terbuka. 🎉</p>
            )}
          </Card>

          <Card title="Aktivitas worker (jobs)" icon={Cpu}>
            {recentJobs.length ? (
              <ul className="space-y-1.5 text-xs">
                {recentJobs.map((j) => (
                  <li key={j.id} className="flex items-center justify-between gap-2">
                    <span className="truncate">
                      <span className="font-mono text-[10px] text-zinc-400">{j.type}</span> {j.input?.file_name}
                    </span>
                    <span
                      className={cx(
                        'shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold',
                        j.status === 'DONE' && 'bg-emerald-100 text-emerald-700',
                        j.status === 'FAILED' && 'bg-rose-100 text-rose-700',
                        (j.status === 'RUNNING' || j.status === 'QUEUED') && 'bg-sky-100 text-sky-700',
                      )}
                    >
                      {j.status}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-zinc-500">Belum ada job. Unggah font untuk menjalankan X-Ray.</p>
            )}
          </Card>
        </div>

        <Card title="Rilis & X-Ray terbaru" bodyClassName="p-0">
          <table className="w-full text-left text-xs">
            <thead className="bg-zinc-50 text-[11px] text-zinc-500">
              <tr>
                <th className="px-4 py-2 font-medium">Kode</th>
                <th className="px-4 py-2 font-medium">Versi</th>
                <th className="px-4 py-2 font-medium">Sumber</th>
                <th className="px-4 py-2 font-medium">X-Ray</th>
                <th className="px-4 py-2 font-medium">Waktu</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {[...releases]
                .sort((a, b) => b.created_at.localeCompare(a.created_at))
                .slice(0, 6)
                .map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-2 font-mono font-semibold">{r.tracking_code}</td>
                    <td className="px-4 py-2">v{r.version}</td>
                    <td className="px-4 py-2 text-zinc-500">{r.source === 'UPLOAD' ? r.file_name : 'Seed'}</td>
                    <td className="px-4 py-2">
                      <QcBadge status={r.xray_status} />
                    </td>
                    <td className="px-4 py-2 text-zinc-500">{fmtDateTime(r.created_at)}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </Card>

        {/* Fase 2 placeholder */}
        <Card
          title="CSV Analytics — Market Metrics Bulanan"
          icon={FileSpreadsheet}
          actions={<PhaseBadge phase={2} />}
          className="border-dashed"
        >
          <div className="grid gap-6 lg:grid-cols-[1fr_1.2fr]">
            <div className="flex flex-col items-center justify-center rounded-lg border-2 border-dashed border-zinc-200 bg-zinc-50 p-8 text-center">
              <UploadCloud className="mb-2 size-8 text-zinc-300" />
              <p className="text-sm font-medium text-zinc-500">Import CSV penjualan marketplace</p>
              <p className="mt-1 text-xs text-zinc-400">Aktif di Fase 2 — data masuk ke entitas <span className="font-mono">market_metrics_monthly</span> lewat job CSV_IMPORT.</p>
            </div>
            <div>
              <p className="mb-2 text-xs font-semibold text-zinc-600">Kontrak kolom CSV (sudah disiapkan di skema):</p>
              <table className="w-full text-xs">
                <tbody className="divide-y divide-zinc-100">
                  {Object.entries(ENTITIES.market_metrics_monthly.fields).map(([k, v]) => (
                    <tr key={k}>
                      <td className="py-1.5 pr-3 font-mono font-semibold">{k}</td>
                      <td className="py-1.5 text-zinc-500">{v}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-3 text-[11px] text-zinc-400">Rencana widget: tren revenue per bulan · top font per marketplace · konversi views → sales · korelasi mood tag vs penjualan.</p>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
