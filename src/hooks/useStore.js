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

/** Runtime font (FontFace + glyph) — otomatis memuat dari IndexedDB. */
export function useFontRuntime(font) {
  const id = font?.id;
  const entry = useSyncExternalStore(subscribeRuntime, () => (id ? getRuntime(id) : null));
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    if (!id || !font?.has_binary || getRuntime(id)) return;
    let alive = true;
    setLoading(true);
    ensureRuntime(id).finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [id, font?.has_binary]);
  return { runtime: entry, loading };
}
