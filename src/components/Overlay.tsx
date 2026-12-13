// Toasts and modal dialogs, available anywhere through useUI().
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

interface ToastOpts { bad?: boolean; action?: { label: string; fn: () => void } }
interface UI {
  toast: (msg: string, o?: ToastOpts) => void;
  openModal: (node: ReactNode) => void;
  closeModal: () => void;
}
const Ctx = createContext<UI | null>(null);
export const useUI = () => { const c = useContext(Ctx); if (!c) throw new Error('useUI outside provider'); return c; };

export function UIProvider({ children }: { children: ReactNode }) {
  const [t, setT] = useState<{ msg: string; o: ToastOpts; key: number } | null>(null);
  const [m, setM] = useState<ReactNode>(null);
  const timer = useRef<number | undefined>(undefined);

  const toast = useCallback((msg: string, o: ToastOpts = {}) => {
    setT({ msg, o, key: Date.now() });
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setT(null), o.action ? 9000 : 4500);
  }, []);
  const openModal = useCallback((node: ReactNode) => { setT(null); setM(node); }, []);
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
      {m && <ModalFrame onClose={closeModal}>{m}</ModalFrame>}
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

function ModalFrame({ children, onClose }: { children: ReactNode; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const f = ref.current?.querySelector<HTMLElement>('input:not([disabled]),textarea,select,.btn');
    const id = window.setTimeout(() => f?.focus(), 30);
    return () => window.clearTimeout(id);
  }, []);
  return (
    <div className="ov" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal" role="dialog" aria-modal="true" ref={ref}>{children}</div>
    </div>
  );
}

/** "Are you sure?" dialog. */
export function Confirm({ text, label, onYes, bad }: { text: ReactNode; label: string; onYes: () => void; bad?: boolean }) {
  const { closeModal } = useUI();
  return (
    <>
      <h2>Are you sure?</h2>
      <p style={{ margin: 0 }}>{text}</p>
      <div className="row">
        <button className={`btn ${bad ? 'bad' : ''}`} style={{ flex: 1 }} onClick={onYes}>{label}</button>
        <button className="btn ghost" onClick={closeModal}>Cancel</button>
      </div>
    </>
  );
}
