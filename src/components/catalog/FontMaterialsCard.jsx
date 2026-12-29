import { FolderOpen, Table2 } from 'lucide-react';
import { useI18n } from '../../i18n/index.jsx';
import { updateFont } from '../../services/catalogService.js';
import { FIELD_COLUMNS, saveLink } from '../../services/inventoryService.js';
import { useToast } from '../Toaster.jsx';
import { Card } from '../ui.jsx';
import { OpenLink, TextCell, Thumb } from './cells.jsx';

/** Demo, folder aset, dan thumbnail satu font. Dipakai di detail font & board rilis; data sama dengan tabel Katalog. */
export default function FontMaterialsCard({ font, navigate }) {
  const { t, tError } = useI18n();
  const toast = useToast();
  const save = (col, text) => {
    try {
      saveLink(font.id, col, text);
      return true;
    } catch (err) {
      toast(tError(err), 'error');
      return false;
    }
  };
  return (
    <Card title={t('inv.materials')} icon={FolderOpen}>
      <div className="space-y-3 text-xs">
        <label className="flex w-fit cursor-pointer items-center gap-2 text-ink">
          <input type="checkbox" checked={font.has_demo === true} onChange={(e) => updateFont(font.id, { has_demo: e.target.checked })} className="size-4 accent-white" />
          {t('inv.has_demo')}
        </label>
        {FIELD_COLUMNS.map((col) => (
          <div key={col.id}>
            <span className="mb-1 block font-medium text-ink-2">{t(`inv.col_${col.id}`)}</span>
            <span className="flex items-center gap-1.5">
              {col.id === 'thumbnail_url' && <Thumb key={font.thumbnail_url ?? ''} url={font.thumbnail_url} className="h-9 w-12" />}
              <TextCell col={col.id} value={font[col.id] ?? ''} type="url" inputMode="url" placeholder="https://…" onSave={(v) => save(col, v)} className="border-line-strong! bg-field" aria-label={t(`inv.col_${col.id}`)} />
              <OpenLink url={font[col.id]} label={t(`inv.col_${col.id}`)} />
            </span>
          </div>
        ))}
        <button type="button" onClick={() => navigate('catalog', null, 'table')} className="flex cursor-pointer items-center gap-1 text-ink-3 hover:text-ink">
          <Table2 className="size-3.5" aria-hidden="true" /> {t('inv.fill_many')}
        </button>
      </div>
    </Card>
  );
}
