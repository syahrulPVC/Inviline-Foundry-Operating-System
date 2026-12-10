import { useEffect, useState, useSyncExternalStore } from 'react';
import storage from '../services/storageService.js';
import { ensureRuntime, getRuntime, subscribeRuntime } from '../services/fontRuntime.js';

/** Re-render saat entitas berubah. Mengembalikan array record. */
export function useEntity(entity) {
  const [rows, setRows] = useState(() => storage.list(entity));
  useEffect(() => {
    setRows(storage.list(entity));
    return storage.subscribe((changed) => {
      if (changed === entity) setRows(storage.list(entity));
    });
  }, [entity]);
  return rows;
}

/** Runtime style (FontFace + glyph) — otomatis memuat dari IndexedDB. */
export function useStyleRuntime(style) {
  const key = style?.binary_key ?? null;
  const entry = useSyncExternalStore(subscribeRuntime, () => getRuntime(key));
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    if (!key || getRuntime(key)) return;
    let alive = true;
    setLoading(true);
    ensureRuntime(key).finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [key]);
  return { runtime: entry, loading };
}

/**
 * Re-render saat preferensi storage berubah (setPref / import backup).
 * `read` = fungsi pembaca (mis. readTrends) — dipanggil ulang tiap perubahan.
 */
export function usePrefValue(read) {
  const [value, setValue] = useState(read);
  useEffect(() => {
    setValue(read());
    return storage.subscribe((changed) => {
      if (changed === '__prefs') setValue(read());
    });
  }, [read]);
  return value;
}
