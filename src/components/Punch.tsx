// The punch: a time printed by the clock. When it first appears it lands like a stamp
// (big and soft, then sharp), and the card it sits on takes a short press.
import { useRef, type ReactNode } from 'react';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import { fmtT } from '../lib/format';

gsap.registerPlugin(useGSAP);

/** Splits "7:05 AM" into the digits and the AM/PM mark (the mark is set smaller). */
export function TimeText({ min, text }: { min?: number | null; text?: string }) {
  const s = text ?? fmtT(min);
  const i = s.indexOf(' ');
  if (i < 0) return <>{s}</>;
  return <>{s.slice(0, i)}<small className="punch-ap">{s.slice(i + 1)}</small></>;
}

export function Punch({ children, min, className = '', stamp = true }: { children?: ReactNode; min?: number | null; className?: string; stamp?: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  useGSAP(() => {
    if (!stamp || !ref.current) return;
    const mm = gsap.matchMedia();
    mm.add('(prefers-reduced-motion: no-preference)', () => {
      const el = ref.current!;
      const card = el.closest<HTMLElement>('[data-punch-card]');
      const tl = gsap.timeline();
      tl.fromTo(el, { scale: 1.45, rotate: -4, opacity: 0, filter: 'blur(6px)' },
        { scale: 1, rotate: 0, opacity: 1, filter: 'blur(0px)', duration: 0.34, ease: 'expo.out', clearProps: 'filter' });
      if (card) tl.fromTo(card, { y: 0 }, { y: 3, duration: 0.06, ease: 'power2.out', yoyo: true, repeat: 1, clearProps: 'transform' }, 0.06);
    });
    return () => mm.revert();
  }, { dependencies: [] });
  return <span ref={ref} className={`punch ${className}`}>{min !== undefined ? <TimeText min={min} /> : children}</span>;
}
