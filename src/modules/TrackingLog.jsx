import { Fragment, useState } from 'react';
import { ChevronRight, Rocket, Cpu } from 'lucide-react';
import storage from '../services/storageService.js';
import { useEntity } from '../hooks/useStore.js';
import { PageHeader, Card, StageSelect, QcBadge, cx, fmtDate, fmtDateTime, fmtBytes } from '../components/ui.jsx';

export default function TrackingLog({ navigate }) {
  const fonts = useEntity('fonts');
  const releases = useEntity('font_releases_and_xray');
  const jobs = useEntity('jobs');
  const [open, setOpen] = useState(() => new Set());

  const toggle = (id) =>
    setOpen((s) => {
      const n = new Set(s);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });

  function markReleased(r) {
    storage.update('font_releases_and_xray', r.id, { released_at: new Date().toISOString() });
    storage.update('fonts', r.font_id, { stage_status: 'PUBLISHED', current_version: r.version });
  }

  const sorted = [...fonts].sort((a, b) => a.tracking_code.localeCompare(b.tracking_code));

  return (
    <div>
      <PageHeader index={3} title="Tracking & Release Log" subtitle="Kode tracking, riwayat versi, hasil X-Ray per rilis, dan status pipeline." />
      <div className="space-y-6 p-8">
        <Card bodyClassName="p-0">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-zinc-200 bg-zinc-50 text-[11px] uppercase tracking-wider text-zinc-500">
              <tr>
                <th className="w-8" />
                <th className="px-3 py-2.5 font-medium">Kode</th>
                <th className="px-3 py-2.5 font-medium">Nama</th>
                <th className="px-3 py-2.5 font-medium">Kategori</th>
                <th className="px-3 py-2.5 font-medium">Versi aktif</th>
                <th className="px-3 py-2.5 font-medium">X-Ray terakhir</th>
                <th className="px-3 py-2.5 font-medium">Rilis</th>
                <th className="px-3 py-2.5 font-medium">Stage</th>
                <th className="px-3 py-2.5 font-medium">Update</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {sorted.map((f) => {
                const rs = releases.filter((r) => r.font_id === f.id).sort((a, b) => b.created_at.localeCompare(a.created_at));
                const isOpen = open.has(f.id);
                return (
                  <Fragment key={f.id}>
                    <tr className="hover:bg-zinc-50">
                      <td className="pl-3">
                        <button onClick={() => toggle(f.id)} className="rounded p-1 text-zinc-400 hover:bg-zinc-200">
                          <ChevronRight className={cx('size-4 transition-transform', isOpen && 'rotate-90')} />
                        </button>
                      </td>
                      <td className="px-3 py-2.5 font-mono text-xs font-semibold">{f.tracking_code}</td>
                      <td className="px-3 py-2.5">
                        <button onClick={() => navigate('catalog', f.id)} className="font-medium hover:underline">
                          {f.name}
                        </button>
                      </td>
                      <td className="px-3 py-2.5 text-xs text-zinc-500">{f.category}</td>
                      <td className="px-3 py-2.5 font-mono text-xs">{f.current_version ? `v${f.current_version}` : '—'}</td>
                      <td className="px-3 py-2.5">{rs[0] ? <QcBadge status={rs[0].xray_status} /> : <QcBadge status="PENDING" />}</td>
                      <td className="px-3 py-2.5 text-xs text-zinc-500">{rs.length}</td>
                      <td className="px-3 py-2.5">
                        <StageSelect value={f.stage_status} onChange={(v) => storage.update('fonts', f.id, { stage_status: v })} />
                      </td>
                      <td className="px-3 py-2.5 text-xs text-zinc-500">{fmtDate(f.updated_at)}</td>
                    </tr>
                    {isOpen && (
                      <tr className="bg-zinc-50/70">
                        <td />
                        <td colSpan={8} className="px-3 pt-1 pb-4">
                          {rs.length ? (
                            <ol className="relative ml-2 space-y-2 border-l border-zinc-300 pl-5">
                              {rs.map((r) => (
                                <li key={r.id} className="relative">
                                  <span className={cx('absolute top-1.5 -left-[25px] size-2.5 rounded-full ring-2 ring-white', r.released_at ? 'bg-emerald-500' : 'bg-zinc-400')} />
                                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                                    <span className="font-mono font-semibold">v{r.version}</span>
                                    <QcBadge status={r.xray_status} />
                                    <span className="text-zinc-500">{r.source === 'UPLOAD' ? `${r.file_name} · ${r.format} · ${fmtBytes(r.file_size)}` : 'Seed'}</span>
                                    <span className="text-zinc-400">dicatat {fmtDateTime(r.created_at)}</span>
                                    {r.released_at ? (
                                      <span className="text-emerald-700">dirilis {fmtDate(r.released_at)}</span>
                                    ) : (
                                      r.xray_status === 'PASS' && (
                                        <button onClick={() => markReleased(r)} className="flex items-center gap-1 rounded bg-zinc-900 px-2 py-0.5 text-[11px] text-white hover:bg-zinc-700">
                                          <Rocket className="size-3" /> Tandai dirilis
                                        </button>
                                      )
                                    )}
                                  </div>
                                  {r.notes && <p className="mt-0.5 text-[11px] text-zinc-500">{r.notes}</p>}
                                </li>
                              ))}
                            </ol>
                          ) : (
                            <p className="text-xs text-zinc-500">Belum ada rilis/X-Ray.</p>
                          )}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </Card>

        <Card title="Job log (antrean worker)" icon={Cpu} bodyClassName="p-0">
          {jobs.length ? (
            <table className="w-full text-left text-xs">
              <thead className="bg-zinc-50 text-[11px] text-zinc-500">
                <tr>
                  <th className="px-4 py-2 font-medium">Job</th>
                  <th className="px-4 py-2 font-medium">Tipe</th>
                  <th className="px-4 py-2 font-medium">Input</th>
                  <th className="px-4 py-2 font-medium">Status</th>
                  <th className="px-4 py-2 font-medium">Durasi</th>
                  <th className="px-4 py-2 font-medium">Error</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {[...jobs]
                  .sort((a, b) => b.created_at.localeCompare(a.created_at))
                  .map((j) => (
                    <tr key={j.id}>
                      <td className="px-4 py-2 font-mono text-[10px] text-zinc-400">{j.id}</td>
                      <td className="px-4 py-2 font-mono">{j.type}</td>
                      <td className="px-4 py-2">{j.input?.file_name}</td>
                      <td className="px-4 py-2 font-mono font-semibold">{j.status}</td>
                      <td className="px-4 py-2 text-zinc-500">
                        {j.started_at && j.finished_at ? `${new Date(j.finished_at) - new Date(j.started_at)} ms` : '—'}
                      </td>
                      <td className="max-w-sm truncate px-4 py-2 text-rose-600" title={j.error ?? ''}>
                        {j.error ?? ''}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          ) : (
            <p className="p-4 text-xs text-zinc-500">Belum ada job.</p>
          )}
        </Card>
      </div>
    </div>
  );
}
