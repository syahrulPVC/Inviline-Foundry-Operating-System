import { useEffect, useRef } from 'react';
import { useHolo } from './HoloProvider.jsx';

/** Di atas elemen ini cincin disembunyikan supaya tidak pernah menutupi teks, kontrol, atau baris tabel. */
const CLEAR_OF = 'button,a,input,select,textarea,label,table,[role],h1,h2,h3,h4,p,span,li,dt,dd,svg,canvas,img';

/**
 * Spotlight (di belakang UI) + cincin kursor (garis saja). Kursor asli tetap tampil.
 * Hanya menulis transform, maksimal sekali per frame saat pointer bergerak; tidak ada loop saat diam.
 * Mati di Mode Hemat, prefers-reduced-motion, tampilan padat, dan perangkat sentuh.
 */
export default function MetalPointer() {
  const { motion } = useHolo();
  const spot = useRef(null);
  const ring = useRef(null);
  const active = motion === 'full';

  useEffect(() => {
    if (!active || !window.matchMedia('(pointer: fine)').matches) return undefined;
    let raf = 0;
    let last = null;
    const show = (el, on) => el?.toggleAttribute('data-on', on);
    const paint = () => {
      raf = 0;
      const at = `translate3d(${last.clientX}px, ${last.clientY}px, 0)`;
      if (spot.current) spot.current.style.transform = at;
      if (ring.current) ring.current.style.transform = at;
      show(spot.current, true);
      show(ring.current, !last.target.closest?.(CLEAR_OF));
    };
    const onMove = (e) => {
      if (e.pointerType === 'touch') return;
      last = e;
      raf ||= requestAnimationFrame(paint);
    };
    const onLeave = () => {
      cancelAnimationFrame(raf);
      raf = 0;
      show(spot.current, false);
      show(ring.current, false);
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    document.documentElement.addEventListener('mouseleave', onLeave);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('pointermove', onMove);
      document.documentElement.removeEventListener('mouseleave', onLeave);
    };
  }, [active]);

  if (!active) return null;
  return (
    <>
      <div ref={spot} className="metal-spot" aria-hidden="true" />
      <div ref={ring} className="metal-ring" aria-hidden="true" />
    </>
  );
}
