import { ArrowRight, Table2 } from 'lucide-react';
import { useI18n } from '../../i18n/index.jsx';
import { FIELD_COLUMNS, isFilled, PRESET_COLUMNS } from '../../services/inventoryService.js';
import { Card } from '../ui.jsx';

const ROWS = [...PRESET_COLUMNS, 'launch', 'demo', ...FIELD_COLUMNS];

/** Ringkasan: berapa font yang datanya sudah terisi. Klik satu baris → tabel berisi font yang belum. */
export default function DataCompletenessCard({ fonts, navigate }) {
  const { t } = useI18n();
  if (!fonts.length) return null;
  return (
    <Card
      title={t('inv.completeness')}
      icon={Table2}
      actions={
        <button type="button" onClick={() => navigate('catalog', null, 'table')} className="flex cursor-pointer items-center gap-1 text-xs text-ink-3 hover:text-ink">
          {t('inv.open_table')} <ArrowRight className="size-3" aria-hidden="true" />
        </button>
      }
    >
      <ul className="grid gap-x-8 md:grid-cols-2">
        {ROWS.map((c) => {
          const id = typeof c === 'string' ? c : c.id;
          const label = c.kind === 'channel' ? t('inv.link_of', { name: c.name }) : t(`inv.col_${id}`);
          const n = fonts.filter((f) => isFilled(f, c)).length;
          return (
            <li key={id}>
              <button type="button" onClick={() => navigate('catalog', null, `table-${id}`)} title={t('inv.missing_one', { name: label, n: fonts.length - n })} className="group flex w-full cursor-pointer items-center gap-3 py-1.5 text-left text-xs">
                <span className="w-36 truncate text-ink-2 group-hover:text-ink group-hover:underline">{label}</span>
                <span className="h-2 flex-1 overflow-hidden rounded-full bg-steel" aria-hidden="true">
                  <span className="block h-full bg-chrome-hover" style={{ width: `${(n / fonts.length) * 100}%` }} />
                </span>
                <span className="w-14 text-right font-mono text-ink-3 tabular-nums">{n}/{fonts.length}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
