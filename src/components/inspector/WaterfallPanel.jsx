import { useState } from 'react';
import { Sun, Moon } from 'lucide-react';
import { Card, cx } from '../ui.jsx';
import { useI18n } from '../../i18n/index.jsx';

export const WATERFALL_SIZES = [14, 20, 28, 40, 64, 96];

export default function WaterfallPanel({ fontFamily, cssStyle = {} }) {
  const { t } = useI18n();
  const [text, setText] = useState('Sphinx of black quartz, judge my vow 0123456789');
  const [dark, setDark] = useState(false);
  return (
    <Card
      title={t('waterfall.title')}
      actions={
        <div className="flex min-w-0 items-center gap-2">
          <input value={text} onChange={(e) => setText(e.target.value)} className="h-8 w-80 min-w-0 rounded-md border border-line-strong px-2 text-xs" aria-label={t('waterfall.text')} />
          <button onClick={() => setDark((d) => !d)} className="shrink-0 rounded-md p-1.5 text-ink-3 hover:bg-steel" title={t('waterfall.toggle')}>
            {dark ? <Sun className="size-4" /> : <Moon className="size-4" />}
          </button>
        </div>
      }
      bodyClassName="p-0"
    >
      <div className={cx('divide-y', dark ? 'divide-line bg-forge text-ink' : 'divide-black/10 bg-paper text-forge')}>
        {WATERFALL_SIZES.map((s) => (
          <div key={s} className="flex items-baseline gap-4 overflow-hidden px-5 py-3">
            <span className="w-12 shrink-0 text-right font-mono text-[11px] text-ink-4">{s}px</span>
            <span className="whitespace-nowrap" style={{ ...cssStyle, fontFamily, fontSize: `${s}px`, lineHeight: 1.2 }}>
              {text}
            </span>
          </div>
        ))}
      </div>
    </Card>
  );
}
