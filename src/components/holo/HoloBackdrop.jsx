import { useEffect, useRef, useState } from 'react';
import { useHolo } from './HoloProvider.jsx';
import { useSession } from '../../hooks/useAuth.js';

// Adegan penuh di layar sampul/login; diredupkan di belakang workspace agar data tetap dominan.
const INTENSITY = { cover: 1, app: 0.5 };

/**
 * Lapisan latar fixed di belakang seluruh UI (pointer-events: none, aria-hidden).
 * - Selalu: latar statis CSS (gradasi void + kisi titik) — juga fallback aman.
 * - Mode hologram + WebGL: kanvas Three.js dimuat dinamis di atas latar statis.
 * Kanvas dibuat imperatif per mount agar konteks WebGL lama bisa dilepas bersih
 * (StrictMode me-mount dua kali di dev).
 */
export default function HoloBackdrop() {
  const { scene3d, reduced, reportContextLost } = useHolo();
  const hostRef = useRef(null);
  const [live, setLive] = useState(false);
  const session = useSession();
  const stage = session ? 'app' : 'cover';
  const apiRef = useRef(null);
  const stageRef = useRef(stage);
  stageRef.current = stage;

  useEffect(() => {
    apiRef.current?.setIntensity(INTENSITY[stage]);
  }, [stage]);

  useEffect(() => {
    if (!scene3d || !hostRef.current) return undefined;
    let disposed = false;
    let api = null;
    const canvas = document.createElement('canvas');
    canvas.className = 'holo-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    hostRef.current.appendChild(canvas);

    const onPointer = (e) => {
      if (e.pointerType === 'touch') return;
      api?.setPointer((e.clientX / window.innerWidth) * 2 - 1, (e.clientY / window.innerHeight) * 2 - 1);
    };
    // Scroll ditangkap di fase capture: <main> aplikasi dan halaman login sama-sama terbaca.
    const onScroll = (e) => {
      const el = e.target === document ? document.scrollingElement : e.target;
      if (el && typeof el.scrollTop === 'number' && el.clientHeight > window.innerHeight * 0.5) api?.setScroll(el.scrollTop);
    };

    import('./holoScene.js')
      .then(({ createHoloScene }) => createHoloScene(canvas, { reduced, onContextLost: () => reportContextLost?.() }))
      .then((scene) => {
        if (disposed) return scene.dispose();
        api = scene;
        apiRef.current = scene;
        scene.setIntensity(INTENSITY[stageRef.current]);
        setLive(true);
        window.addEventListener('pointermove', onPointer, { passive: true });
        document.addEventListener('scroll', onScroll, { capture: true, passive: true });
      })
      .catch(() => reportContextLost?.());

    return () => {
      disposed = true;
      setLive(false);
      window.removeEventListener('pointermove', onPointer);
      document.removeEventListener('scroll', onScroll, { capture: true });
      api?.dispose();
      apiRef.current = null;
      try {
        canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext();
      } catch {
        /* konteks sudah lepas */
      }
      canvas.remove();
    };
  }, [scene3d, reduced, reportContextLost]);

  return (
    <div className="holo-backdrop" data-live={live ? 'true' : undefined} aria-hidden="true">
      <div className="holo-sky" />
      <div ref={hostRef} className="holo-host" />
      <div className="holo-vignette" />
      {/* Distorsi hover panel (dipakai lewat CSS filter: url(#holo-warp) pada lapisan scanline). */}
      <svg className="holo-svg" focusable="false">
        <filter id="holo-warp" x="-2%" y="-2%" width="104%" height="104%">
          <feTurbulence type="fractalNoise" baseFrequency="0.003 0.09" numOctaves="1" seed="2">
            <animate attributeName="seed" values="2;7;4;9;1" dur="0.5s" repeatCount="indefinite" />
          </feTurbulence>
          <feDisplacementMap in="SourceGraphic" scale="12" xChannelSelector="R" yChannelSelector="G" />
        </filter>
      </svg>
    </div>
  );
}
