/**
 * Gerak sinematik Hologram — GSAP + ScrollTrigger.
 *
 * Satu momen orkestrasi per perpindahan tampilan:
 *   1. Header modul "menyala" seperti proyeksi: klip dari atas ke bawah + garis pindai.
 *   2. Panel yang sudah terlihat termaterialisasi bertahap (tilt kecil, blur → tajam).
 *   3. Panel di bawah lipatan muncul saat di-scroll (ScrollTrigger, scroller = <main>).
 *
 * Aturan keamanan:
 * - Hanya opacity/transform/filter; tidak pernah visibility → elemen tetap fokusable.
 *   Fokus keyboard ke panel yang belum muncul langsung menampilkannya.
 * - clearProps di akhir agar tidak ada transform/filter tertinggal (sticky, popover, tabel).
 * - gsap.context().revert() saat rute berganti / unmount → tanpa trigger yatim / memory leak.
 * - Mati total saat data-motion="reduced" (preferensi sistem, mode lite, atau toggle off).
 */
import { useLayoutEffect } from 'react';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

gsap.registerPlugin(ScrollTrigger);

const PANEL_SEL = '.metal-panel, [data-holo-reveal]';
const HIDDEN = { opacity: 0, y: 26, rotateX: -7, filter: 'blur(6px)' };
const SHOWN = { opacity: 1, y: 0, rotateX: 0, filter: 'blur(0px)' };
const CLEAR = 'opacity,transform,filter';

/** Panel teratas saja: panel di dalam panel ikut induknya. */
function topLevelPanels(root) {
  return [...root.querySelectorAll(PANEL_SEL)].filter((el) => {
    const parent = el.parentElement?.closest(PANEL_SEL);
    return !parent || !root.contains(parent);
  });
}

/**
 * @param {React.RefObject<HTMLElement>} scrollerRef  elemen scroll (main)
 * @param {string} routeKey  berubah tiap perpindahan tampilan
 * @param {boolean} enabled
 */
export function useHoloMotion(scrollerRef, routeKey, enabled) {
  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    if (!enabled || !scroller) return undefined;
    let ro = null;
    let refreshTimer = 0;
    let started = false;
    let raf = 0;
    let offFocus = null;

    const ctx = gsap.context(() => {}, scroller);

    const run = () => {
      if (started) return;
      // Tunggu modul lazy (Suspense) benar-benar terpasang.
      const header = scroller.querySelector('[data-holo-header]');
      const panels = topLevelPanels(scroller);
      if (!header && !panels.length) return;
      started = true;

      ctx.add(() => {
        const viewBottom = scroller.getBoundingClientRect().bottom;
        const above = panels.filter((el) => el.getBoundingClientRect().top < viewBottom - 24);
        const below = panels.filter((el) => !above.includes(el));
        if (panels.length) gsap.set(panels, { transformPerspective: 1100, transformOrigin: '50% 0%' });

        const tl = gsap.timeline({ defaults: { ease: 'power3.out' } });
        if (header) {
          const beam = header.querySelector('[data-holo-beam]');
          tl.fromTo(header, { clipPath: 'inset(0 0 100% 0)', opacity: 0.4 }, { clipPath: 'inset(0 0 0% 0)', opacity: 1, duration: 0.6, ease: 'power2.inOut', clearProps: 'clipPath,opacity' });
          if (beam) tl.fromTo(beam, { yPercent: -100, opacity: 1 }, { yPercent: 1400, opacity: 0, duration: 0.6, ease: 'power2.inOut' }, '<');
          const title = header.querySelectorAll('[data-holo-title] > *');
          if (title.length) tl.fromTo(title, { opacity: 0, y: 10, filter: 'blur(8px)' }, { opacity: 1, y: 0, filter: 'blur(0px)', duration: 0.55, stagger: 0.06, clearProps: CLEAR }, '-=0.35');
        }
        if (above.length) tl.fromTo(above, HIDDEN, { ...SHOWN, duration: 0.75, stagger: 0.07, clearProps: CLEAR }, header ? '-=0.4' : 0);

        if (below.length) {
          gsap.set(below, HIDDEN);
          const reveal = (els) => gsap.to(els, { ...SHOWN, duration: 0.6, stagger: 0.06, ease: 'power3.out', overwrite: true, clearProps: CLEAR });
          ScrollTrigger.batch(below, {
            scroller,
            start: 'top 94%',
            once: true,
            onEnter: reveal,
            onEnterBack: reveal,
            onLeave: reveal,
            onLeaveBack: reveal,
          });
          // Aksesibilitas: fokus keyboard ke panel tersembunyi → tampilkan segera.
          const onFocus = (e) => {
            const p = e.target.closest?.(PANEL_SEL);
            const top = below.find((el) => el === p || el.contains(e.target));
            if (top && Number(gsap.getProperty(top, 'opacity')) < 1) reveal([top]);
          };
          scroller.addEventListener('focusin', onFocus);
          offFocus = () => scroller.removeEventListener('focusin', onFocus);
          // Tinggi konten berubah (data dimuat, tab dibuka) → posisi trigger dihitung ulang.
          ro = new ResizeObserver(() => {
            clearTimeout(refreshTimer);
            refreshTimer = setTimeout(() => ScrollTrigger.refresh(), 120);
          });
          if (scroller.firstElementChild) ro.observe(scroller.firstElementChild);
        }
      });
    };

    run();
    // Modul lazy belum terpasang → coba lagi beberapa frame (maks ±1 detik).
    let tries = 0;
    const retry = () => {
      if (started || tries++ > 60) return;
      run();
      raf = requestAnimationFrame(retry);
    };
    if (!started) raf = requestAnimationFrame(retry);

    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(refreshTimer);
      ro?.disconnect();
      offFocus?.();
      ctx.revert();
    };
  }, [scrollerRef, routeKey, enabled]);
}
