import { useCallback, useEffect, useState } from 'react';

/** Jarak minimal antar pemeriksaan, supaya sering berpindah tab tidak memicu banyak permintaan. */
const MIN_GAP_MS = 60_000;
const EVERY_MS = 10 * 60_000;

const ENTRY = /\/assets\/index-[\w-]+\.js/;
/** File utama build yang sedang berjalan; null saat mode pengembangan (tidak ada yang diperiksa). */
const running = () => document.querySelector('script[type="module"][src*="/assets/index-"]')?.getAttribute('src').match(ENTRY)?.[0] ?? null;

/** File utama build yang sekarang ada di server, atau null bila tidak terjangkau. */
async function latest() {
  try {
    const res = await fetch('/', { cache: 'no-store', signal: AbortSignal.timeout(15_000) });
    return res.ok ? ((await res.text()).match(ENTRY)?.[0] ?? null) : null;
  } catch {
    return null;
  }
}

/**
 * Apakah situs sudah memuat build yang lebih baru dari tab ini? Diperiksa berkala dan saat tab dibuka kembali.
 * Halaman tidak dimuat ulang sendiri, supaya isian yang belum disimpan tidak hilang.
 * @returns {{ available: boolean, dismiss: () => void }} `dismiss` menyembunyikan sampai ada build berikutnya
 */
export function useAppUpdate() {
  const [found, setFound] = useState(null);
  const [dismissed, setDismissed] = useState(null);

  useEffect(() => {
    const current = running();
    if (!current) return undefined;
    let last = Date.now();
    const check = async () => {
      last = Date.now();
      const next = await latest();
      if (next) setFound(next === current ? null : next);
      return Boolean(next && next !== current);
    };
    const onShow = () => document.visibilityState === 'visible' && Date.now() - last >= MIN_GAP_MS && check();
    // Potongan build lama sudah dihapus dari server. Bila modul gagal dibuka sampai layar kosong, langsung muat versi baru.
    const onMissing = async () => {
      if ((await check()) && !document.getElementById('root')?.childElementCount) window.location.reload();
    };
    const timer = setInterval(onShow, EVERY_MS);
    document.addEventListener('visibilitychange', onShow);
    window.addEventListener('vite:preloadError', onMissing);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onShow);
      window.removeEventListener('vite:preloadError', onMissing);
    };
  }, []);

  return { available: found !== null && found !== dismissed, dismiss: useCallback(() => setDismissed(found), [found]) };
}
