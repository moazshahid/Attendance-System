// Toasts and modal dialogs, available anywhere through useUI().
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { t } from '../i18n';

interface ToastOpts { bad?: boolean; action?: { label: string; fn: () => void } }
interface UI {
  toast: (msg: string, o?: ToastOpts) => void;
  /** wide: a larger dialog, for forms with a table in them. */
  openModal: (node: ReactNode, o?: { wide?: boolean }) => void;
  closeModal: () => void;
}
const Ctx = createContext<UI | null>(null);
export const useUI = () => { const c = useContext(Ctx); if (!c) throw new Error('useUI outside provider'); return c; };

export function UIProvider({ children }: { children: ReactNode }) {
  const [t, setT] = useState<{ msg: string; o: ToastOpts; key: number } | null>(null);
  const [m, setM] = useState<ReactNode>(null);
  const [wide, setWide] = useState(false);
  const timer = useRef<number | undefined>(undefined);

  const toast = useCallback((msg: string, o: ToastOpts = {}) => {
    setT({ msg, o, key: Date.now() });
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setT(null), o.action ? 9000 : 4500);
  }, []);
  const openModal = useCallback((node: ReactNode, o?: { wide?: boolean }) => { setT(null); setWide(!!o?.wide); setM(node); }, []);
  const closeModal = useCallback(() => setM(null), []);
  const ui = useMemo(() => ({ toast, openModal, closeModal }), [toast, openModal, closeModal]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setM(null); };
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, []);

  return (
    <Ctx.Provider value={ui}>
      {children}
      {m && <ModalFrame onClose={closeModal} wide={wide}>{m}</ModalFrame>}
      <div aria-live="polite" role="status">
        {t && (
          <div key={t.key} className={`toast ${t.o.bad ? 'bad' : ''}`}>
            <span>{t.msg}</span>
            {t.o.action && <button onClick={() => { t.o.action!.fn(); setT(null); }}>{t.o.action.label}</button>}
          </div>
        )}
      </div>
    </Ctx.Provider>
  );
}

function ModalFrame({ children, onClose, wide }: { children: ReactNode; onClose: () => void; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const f = ref.current?.querySelector<HTMLElement>('input:not([disabled]),textarea,select,.btn');
    const id = window.setTimeout(() => f?.focus(), 30);
    return () => window.clearTimeout(id);
  }, []);
  return (
    <div className="ov" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" ref={ref}>{children}</div>
    </div>
  );
}

/** "Are you sure?" dialog. onYes may be async; the button waits for it. */
export function Confirm({ text, label, onYes, bad, title }: { text: ReactNode; label: string; onYes: () => void | Promise<void>; bad?: boolean; title?: string }) {
  const { closeModal } = useUI();
  const [busy, setBusy] = useState(false);
  return (
    <>
      <h2>{title ?? t('are_you_sure')}</h2>
      <div style={{ margin: 0 }}>{text}</div>
      <div className="row">
        <button className={`btn ${bad ? 'bad' : ''}`} style={{ flex: 1 }} disabled={busy}
          onClick={async () => { setBusy(true); try { await onYes(); } finally { setBusy(false); } }}>{busy ? t('working') : label}</button>
        <button className="btn ghost" onClick={closeModal} disabled={busy}>{t('cancel')}</button>
      </div>
    </>
  );
}
