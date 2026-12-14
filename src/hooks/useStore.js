import { useEffect, useState, useSyncExternalStore } from 'react';
import storage from '../services/storageService.js';
import { ensureRuntime, getPreview, getRuntime, requestPreview, subscribeRuntime } from '../services/fontRuntime.js';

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
 * Face preview ringan untuk thumbnail (tanpa X-Ray). File baru diminta saat
 * elemen `ref` mendekati viewport, sehingga grid besar tidak memuat semua file sekaligus.
 * @returns {{ ref: (el: Element|null) => void, preview: { status: string, cssFamily: string|null } | null }}
 */
export function useFontPreview(binaryKey) {
  const key = binaryKey ?? null;
  const preview = useSyncExternalStore(subscribeRuntime, () => getPreview(key));
  const [el, setEl] = useState(null);
  useEffect(() => {
    if (!key || getPreview(key)) return;
    if (!el || typeof IntersectionObserver === 'undefined') {
      if (!el) return;
      requestPreview(key);
      return;
    }
    const io = new IntersectionObserver(
      (items) => {
        if (items.some((i) => i.isIntersecting)) {
          requestPreview(key);
          io.disconnect();
        }
      },
      { rootMargin: '200px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [key, el]);
  return { ref: setEl, preview };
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
