/**
 * Mode Hologram — Spatial HUD Inviline Foundry OS.
 *
 * Satu sumber kebenaran untuk efek visual berat:
 * - `enabled`   : pilihan pengguna (preferensi `holo_mode`, ikut backup JSON).
 * - `webgl`     : browser mampu membuat konteks WebGL.
 * - `powerSave` : Save-Data / prefers-reduced-data / baterai lemah tanpa charger / perangkat sangat rendah.
 * - `reduced`   : prefers-reduced-motion.
 *
 * Turunannya ditulis ke <html> agar CSS bisa bereaksi tanpa prop drilling:
 *   data-fx="holo" | "lite"     → kaca buram, scanline & distorsi hover hanya saat "holo"
 *   data-motion="full" | "reduced"
 * Tidak ada state data/role yang disentuh — murni presentasi.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import storage from '../../services/storageService.js';

export const HOLO_PREF = 'holo_mode';

const HoloCtx = createContext({
  enabled: false,
  setEnabled: () => {},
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

  const setEnabled = useCallback((next) => {
    storage.setPref(HOLO_PREF, Boolean(next));
    setEnabledState(Boolean(next));
    if (next) setContextLost(false);
  }, []);

  const reportContextLost = useCallback(() => setContextLost(true), []);

  const fx = enabled && !powerSave ? 'holo' : 'lite';
  const scene3d = fx === 'holo' && webgl && !contextLost;
  const motion = fx === 'holo' && !reduced ? 'full' : 'reduced';

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.fx = fx;
    root.dataset.motion = motion;
  }, [fx, motion]);

  const value = useMemo(
    () => ({ enabled, setEnabled, webgl: webgl && !contextLost, powerSave, reduced, scene3d, fx, motion, reportContextLost }),
    [enabled, setEnabled, webgl, contextLost, powerSave, reduced, scene3d, fx, motion, reportContextLost],
  );
  return <HoloCtx.Provider value={value}>{children}</HoloCtx.Provider>;
}

export const useHolo = () => useContext(HoloCtx);
