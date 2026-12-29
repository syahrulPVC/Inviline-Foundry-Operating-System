/**
 * Efek Dark Metal & Mode Hemat — Inviline Foundry OS.
 *
 * Satu sumber kebenaran untuk efek visual berat:
 * - `eco`       : Mode Hemat pilihan pengguna (kebalikan preferensi `holo_mode`, ikut backup JSON).
 * - `dense`     : tampilan padat data (DENSE_MODULES) → efek berat ditahan walau Mode Hemat mati.
 * - `webgl`     : browser mampu membuat konteks WebGL.
 * - `powerSave` : Save-Data / prefers-reduced-data / baterai lemah tanpa charger / perangkat sangat rendah.
 * - `reduced`   : prefers-reduced-motion.
 *
 * Turunannya ditulis ke <html> agar CSS bisa bereaksi tanpa prop drilling:
 *   data-fx="holo" | "lite"     → "lite" = Mode Hemat, hemat daya, atau tampilan padat
 *   data-motion="full" | "reduced"
 * Tidak ada state data/role yang disentuh — murni presentasi.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import storage from '../../services/storageService.js';

export const HOLO_PREF = 'holo_mode';

/**
 * Katalog (134+ font), antrean/karantina, dan tabel audit: tanpa WebGL, reveal panel, spotlight,
 * maupun cincin kursor, agar scroll dan baris tabel tetap ringan.
 */
export const DENSE_MODULES = ['catalog', 'inventory', 'review', 'detections', 'tracking', 'watchdog', 'coverage', 'bundle', 'cannibal', 'ledger'];

const HoloCtx = createContext({
  eco: true,
  setEco: () => {},
  dense: false,
  setDense: () => {},
  webgl: false,
  powerSave: false,
  reduced: true,
  scene3d: false,
  fx: 'lite',
  motion: 'reduced',
  reportContextLost: () => {},
});

function readPref() {
  const v = storage.getPref(HOLO_PREF, true);
  return v !== false && v !== 'off';
}

/** Uji sekali: bisakah browser membuat konteks WebGL? Konteks uji langsung dilepas. */
let webglCache = null;
export function detectWebGL() {
  if (webglCache != null) return webglCache;
  try {
    const c = document.createElement('canvas');
    // Three.js modern hanya memakai WebGL 2.
    const gl = c.getContext('webgl2');
    webglCache = Boolean(gl);
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  } catch {
    webglCache = false;
  }
  return webglCache;
}

function useMedia(query) {
  const [match, setMatch] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setMatch(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [query]);
  return match;
}

/** Hemat daya: Save-Data, reduced-data, perangkat sangat rendah, atau baterai ≤ 20% tanpa charger. */
function usePowerSave() {
  const reducedData = useMedia('(prefers-reduced-data: reduce)');
  const [battery, setBattery] = useState(false);
  const staticLow = useMemo(() => {
    const nav = typeof navigator !== 'undefined' ? navigator : {};
    const saveData = Boolean(nav.connection?.saveData);
    const lowEnd = (nav.deviceMemory && nav.deviceMemory <= 2) || (nav.hardwareConcurrency && nav.hardwareConcurrency <= 2);
    return saveData || Boolean(lowEnd);
  }, []);

  useEffect(() => {
    let bat = null;
    let alive = true;
    const update = () => alive && bat && setBattery(!bat.charging && bat.level <= 0.2);
    navigator.getBattery?.()
      .then((b) => {
        bat = b;
        update();
        b.addEventListener('chargingchange', update);
        b.addEventListener('levelchange', update);
      })
      .catch(() => {});
    return () => {
      alive = false;
      bat?.removeEventListener('chargingchange', update);
      bat?.removeEventListener('levelchange', update);
    };
  }, []);

  return staticLow || reducedData || battery;
}

export function HoloProvider({ children }) {
  const [enabled, setEnabledState] = useState(readPref);
  const [dense, setDense] = useState(false);
  const reduced = useMedia('(prefers-reduced-motion: reduce)');
  const powerSave = usePowerSave();
  const [webgl] = useState(detectWebGL);
  const [contextLost, setContextLost] = useState(false);

  // Ikuti perubahan preferensi (mis. import backup JSON).
  useEffect(
    () =>
      storage.subscribe((entity) => {
        if (entity === '__prefs') setEnabledState(readPref());
      }),
    [],
  );

  const setEco = useCallback((eco) => {
    storage.setPref(HOLO_PREF, !eco);
    setEnabledState(!eco);
    if (!eco) setContextLost(false);
  }, []);

  const reportContextLost = useCallback(() => setContextLost(true), []);

  const fx = enabled && !powerSave && !dense ? 'holo' : 'lite';
  const scene3d = fx === 'holo' && webgl && !contextLost;
  const motion = fx === 'holo' && !reduced ? 'full' : 'reduced';

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.fx = fx;
    root.dataset.motion = motion;
  }, [fx, motion]);

  const value = useMemo(
    () => ({ eco: !enabled, setEco, dense, setDense, webgl: webgl && !contextLost, powerSave, reduced, scene3d, fx, motion, reportContextLost }),
    [enabled, setEco, dense, webgl, contextLost, powerSave, reduced, scene3d, fx, motion, reportContextLost],
  );
  return <HoloCtx.Provider value={value}>{children}</HoloCtx.Provider>;
}

export const useHolo = () => useContext(HoloCtx);
