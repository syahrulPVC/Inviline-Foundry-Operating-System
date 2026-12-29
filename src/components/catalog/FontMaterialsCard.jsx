import { FolderOpen, Table2 } from 'lucide-react';
import { useI18n } from '../../i18n/index.jsx';
import { updateFont } from '../../services/catalogService.js';
import { FIELD_COLUMNS, saveLink } from '../../services/inventoryService.js';
import { useEntity, usePrefValue } from '../../hooks/useStore.js';
import storage from '../../services/storageService.js';
import { fontTier, guidelineRule, readRules, RULES_PREF } from '../../services/releaseGate.js';
import { demoLabel, readDemo } from '../../services/demoStandard.js';
import { labelOf } from '../../services/sketchDefs.js';
import { useToast } from '../Toaster.jsx';
import { Card } from '../ui.jsx';
import { OpenLink, TextCell, Thumb } from './cells.jsx';

const readRulesKey = () => JSON.stringify(storage.getPref(RULES_PREF, null));

/** Demo, folder aset, dan thumbnail satu font. Dipakai di detail font & board rilis; data sama dengan tabel Katalog. */
export default function FontMaterialsCard({ font, navigate }) {
  const { t, tError } = useI18n();
  const toast = useToast();
  const releases = useEntity('font_releases_and_xray');
  usePrefValue(readRulesKey);
  const rules = readRules();
  const rule = guidelineRule(font, fontTier(font, { releases, rules }).tier, rules);
  const demo = rule && readDemo(rule);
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
        {demo && (
          <button type="button" onClick={() => navigate('guidelines', null, rule.category)} title={t('inv.demo_open')} className="block w-full cursor-pointer rounded-lg bg-field px-3 py-2 text-left ring-1 ring-line hover:ring-line-bright">
            <span className="block font-medium text-ink">{t('inv.demo_standard', { kind: labelOf(rule.category), tier: t(`guidelines.tier_${rule.tier}`), n: demo.glyphs })}</span>
            <span className="mt-0.5 block text-ink-3">{demo.sets.map(demoLabel).join(' + ')}</span>
          </button>
        )}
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
