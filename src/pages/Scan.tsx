// Gate scanner. The guard scans each worker's card on the way in and on the way out.
// Works without internet: scans are kept on the phone and sent automatically later.
import jsQR from 'jsqr';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useAuth } from '../auth/AuthProvider';
import { Icon } from '../components/Icon';
import { Punch, TimeText } from '../components/Punch';
import { useUI } from '../components/Overlay';
import { Empty, PageHead, Pill, WorkerPhoto } from '../components/ui';
import { db, useDb } from '../data/store';
import { t, useLang, type TKey } from '../i18n';
import { sitesListFor } from '../lib/access';
import { qrText, tokenFromQr } from '../lib/badges';
import { minAt, nowMs } from '../lib/clock';
import { fmtHM, fmtT } from '../lib/format';
import {
  doneToday, failedScans, newScanId, photoGet, queueRemove, refreshRoster, rosterGet, submitScan, syncQueue,
  useOnline, usePending, waitingScans, onQueueChange, type QueuedScan, type Roster, type RosterWorker, type ScanResult, type SendOutcome,
} from '../lib/offline';
import { photoUrl } from '../lib/photos';

interface Who { id: number; code: string; name: string; trade: string; siteId: string; photoPath: string | null }
type Tone = 'ok' | 'info' | 'warn' | 'bad';
interface Shown {
  key: string; tone: Tone; title: string; detail?: string; who: Who | null; time: string | null;
  chips: string[]; sending?: boolean;
}
interface Line { id: string; who: Who | null; code: string; action: string; tone: Tone; at: string; waiting: boolean; failed?: string }

const SITE_KEY = (uid: string) => `att-scan-site:${uid}`;
const SAME_CARD_MS = 4000;

// ---------- sound and vibration ----------
let audio: AudioContext | null = null;
function unlockAudio() {
  try {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!audio && AC) audio = new AC();
    void audio?.resume();
  } catch { /* no audio */ }
}
function feedback(tone: Tone) {
  const pattern: Record<Tone, [number, number][]> = { ok: [[880, 0.12]], info: [[740, 0.1], [988, 0.12]], warn: [[600, 0.09], [600, 0.09]], bad: [[220, 0.32]] };
  try {
    if (audio) {
      let at = audio.currentTime;
      for (const [hz, len] of pattern[tone]) {
        const o = audio.createOscillator(), g = audio.createGain();
        o.frequency.value = hz; o.type = tone === 'bad' ? 'square' : 'sine';
        g.gain.setValueAtTime(0.18, at); g.gain.exponentialRampToValueAtTime(0.001, at + len);
        o.connect(g).connect(audio.destination); o.start(at); o.stop(at + len);
        at += len + 0.06;
      }
    }
    navigator.vibrate?.(tone === 'bad' ? [120, 60, 120] : tone === 'warn' ? [60, 50, 60] : 80);
  } catch { /* ignore */ }
}

// ---------- photos kept on the phone ----------
function usePhotoSrc(path: string | null | undefined) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let live = true, obj: string | null = null;
    setSrc(null);
    if (!path) return;
    (async () => {
      const hit = await photoGet(path).catch(() => undefined);
      if (hit && live) { obj = URL.createObjectURL(hit.blob); setSrc(obj); return; }
      if (navigator.onLine) { const u = await photoUrl(path).catch(() => null); if (live) setSrc(u); }
    })();
    return () => { live = false; if (obj) URL.revokeObjectURL(obj); };
  }, [path]);
  return src;
}
function Photo({ who, size }: { who: Who; size: number }) {
  const src = usePhotoSrc(who.photoPath);
  return <WorkerPhoto w={{ id: who.id, name: who.name, photoPath: null }} size={size} src={src} />;
}

const fromRoster = (w: RosterWorker): Who => ({ id: w.id, code: w.code, name: w.name, trade: w.trade, siteId: w.siteId, photoPath: w.photoPath });
const fromResult = (r: ScanResult): Who | null => r.worker && ({ id: Number(r.worker.id), code: r.worker.code, name: r.worker.name, trade: r.worker.trade ?? '', siteId: r.worker.site_id, photoPath: r.worker.photo_path });

/** What the server's answer means for the guard. */
function describe(r: ScanResult, siteId: string): Omit<Shown, 'key'> {
  const who = fromResult(r);
  const time = fmtT(minAt(r.at));
  const chips: string[] = [];
  if (r.other_site && who) chips.push(t('works_at', { site: db.siteMap[who.siteId]?.name ?? t('another_site') }));
  if (r.offline) chips.push(t('sent_late'));
  switch (r.action) {
    case 'in': return { tone: 'ok', title: t('scan_in'), who, time, chips };
    case 'back_in': return { tone: 'ok', title: t('scan_back_in'), who, time, chips };
    case 'out': {
      const worked = r.check_in && r.check_out ? (new Date(r.check_out).getTime() - new Date(r.check_in).getTime()) / 60000 : null;
      return { tone: 'info', title: t('scan_out'), detail: worked != null ? t('on_site_for', { time: fmtHM(worked) }) : undefined, who, time, chips };
    }
    case 'duplicate': {
      const last = r.check_out ? t('already_out_at', { time: fmtT(minAt(r.check_out)) }) : r.check_in ? t('already_in_at', { time: fmtT(minAt(r.check_in)) }) : '';
      return { tone: 'warn', title: t('scan_duplicate'), detail: last, who, time, chips };
    }
    case 'replaced': return { tone: 'bad', title: t('scan_replaced'), detail: t('scan_replaced_hint'), who, time, chips };
    case 'left': return { tone: 'bad', title: t('scan_left'), detail: t('scan_left_hint'), who, time, chips };
    default: return { tone: 'bad', title: t('scan_unknown'), detail: siteId ? t('scan_unknown_hint') : '', who: null, time, chips };
  }
}
const lineAction = (a: string): [string, Tone] => {
  const m: Record<string, [TKey, Tone]> = {
    in: ['act_in', 'ok'], back_in: ['act_back_in', 'ok'], out: ['act_out', 'info'], duplicate: ['act_duplicate', 'warn'],
    unknown: ['act_unknown', 'bad'], replaced: ['act_replaced', 'bad'], left: ['act_left', 'bad'],
  };
  const [k, tone] = m[a] ?? ['act_unknown', 'bad'];
  return [t(k), tone];
};

export default function Scan() {
  useDb(); useLang();
  const { me } = useAuth();
  const { openModal, closeModal } = useUI();
  const uid = me!.id;
  const sites = sitesListFor(me, 'scan').filter((s) => s.active);
  const [siteId, setSiteIdState] = useState(() => {
    const s = localStorage.getItem(SITE_KEY(uid));
    return s && sites.some((x) => x.id === s) ? s : sites[0]?.id ?? '';
  });
  const setSiteId = (s: string) => { setSiteIdState(s); localStorage.setItem(SITE_KEY(uid), s); };
  const online = useOnline();
  const pend = usePending(uid);
  const [roster, setRoster] = useState<Roster | null>(null);
  const [rosterErr, setRosterErr] = useState(false);
  const [shown, setShown] = useState<Shown | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [cam, setCam] = useState<'off' | 'starting' | 'on' | 'denied' | 'nocam' | 'insecure' | 'error'>('off');
  const [flash, setFlash] = useState<Tone | null>(null);
  const [typed, setTyped] = useState('');
  const [syncing, setSyncing] = useState(false);

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const loopRef = useRef<number | null>(null);
  const lastRef = useRef<{ text: string; at: number }>({ text: '', at: 0 });
  const shownKey = useRef('');
  const wantCam = useRef(false);
  const rosterRef = useRef<Roster | null>(null);
  rosterRef.current = roster;
  const site = db.siteMap[siteId];

  // ---------- the worker list kept on the phone ----------
  const loadRoster = useCallback(async (force = false) => {
    if (!siteId) return;
    const cached = await rosterGet(uid, siteId).catch(() => undefined);
    if (cached) setRoster(cached);
    const old = !cached || Date.now() - cached.fetchedAt > 15 * 60 * 1000;
    if ((force || old) && navigator.onLine) {
      try { const r = await refreshRoster(uid, siteId); if (r) setRoster(r); setRosterErr(false); }
      catch { setRosterErr(!cached); }
    } else if (!cached) setRosterErr(true);
  }, [uid, siteId]);
  useEffect(() => { setRoster(null); void loadRoster(); }, [loadRoster]);
  useEffect(() => { if (online) void loadRoster(); }, [online, loadRoster]);

  // ---------- this phone's scans today ----------
  const loadLines = useCallback(async () => {
    const [done, waiting, failed] = await Promise.all([doneToday(uid), waitingScans(uid), failedScans(uid)]);
    const byToken = new Map<string, RosterWorker>(), byCode = new Map<string, RosterWorker>();
    for (const w of rosterRef.current?.workers ?? []) { if (w.token) byToken.set(qrText(w.token), w); byCode.set(w.code.toUpperCase(), w); }
    const localWho = (code: string): Who | null => { const w = byToken.get(code) ?? byCode.get(code.toUpperCase()); return w ? fromRoster(w) : null; };
    const out: Line[] = [
      ...failed.map((q): Line => ({ id: q.id, who: localWho(q.code), code: q.code, action: t('not_saved'), tone: 'bad', at: q.deviceAt, waiting: false, failed: q.failed })),
      ...waiting.map((q): Line => ({ id: q.id, who: localWho(q.code), code: q.code, action: t('waiting_to_send'), tone: 'warn', at: q.deviceAt, waiting: true })),
      ...done.map((r): Line => { const [a, tone] = lineAction(r.action); return { id: r.id, who: fromResult(r), code: '', action: a, tone, at: r.at, waiting: false }; }),
    ];
    out.sort((a, b) => b.at.localeCompare(a.at));
    setLines(out);
  }, [uid]);
  useEffect(() => { void loadLines(); return onQueueChange(() => void loadLines()); }, [loadLines, roster]);

  // ---------- recording a scan ----------
  const findLocal = (code: string): Who | null => {
    const r = rosterRef.current;
    if (code.startsWith('ATS:')) {
      const tok = code.slice(4);
      const w = r?.workers.find((x) => x.token === tok);
      return w ? fromRoster(w) : null;
    }
    const c = code.trim().toUpperCase();
    const digits = /^\d+$/.test(c) ? `${db.settings.codePrefix}-${c.padStart(4, '0')}` : null;
    const w = r?.workers.find((x) => x.code.toUpperCase() === c || (digits && x.code.toUpperCase() === digits));
    if (w) return fromRoster(w);
    const dw = db.workers.find((x) => x.code.toUpperCase() === c || (digits && x.code.toUpperCase() === digits));
    return dw ? { id: dw.id, code: dw.code, name: dw.name, trade: dw.trade, siteId: dw.siteId, photoPath: dw.photoPath } : null;
  };

  const show = (s: Omit<Shown, 'key'>, key: string, sound = true) => {
    shownKey.current = key;
    setShown({ ...s, key });
    if (sound) { feedback(s.tone); setFlash(s.tone); window.setTimeout(() => setFlash(null), 900); }
  };

  async function record(code: string, method: 'qr' | 'number') {
    if (!siteId) return;
    const q: QueuedScan = { id: newScanId(), userId: uid, siteId, code, method, deviceAt: new Date(nowMs()).toISOString(), createdAt: Date.now(), tries: 0 };
    const local = findLocal(code);
    show({ tone: 'info', title: t('saving'), who: local, time: fmtT(minAt(q.deviceAt)), chips: [], sending: true }, q.id, false);
    const handle = (out: SendOutcome, late: boolean) => {
      if (shownKey.current !== q.id) return;  // the guard has scanned someone else since
      if (out.ok) show(describe(out.result, siteId), q.id, !late);
      else if (out.reason === 'refused') {
        void queueRemove(q.id);
        show({ tone: 'bad', title: t('scan_refused'), detail: /not_allowed/.test(out.message ?? '') ? t('scan_not_allowed') : out.message, who: local, time: null, chips: [] }, q.id);
      } else {
        show({
          tone: local ? 'ok' : 'warn', title: t('saved_on_phone'),
          detail: out.reason === 'signed_out' ? t('saved_signed_out') : local ? t('saved_offline_hint') : t('saved_unknown_hint'),
          who: local, time: fmtT(minAt(q.deviceAt)), chips: [],
        }, q.id, !late);
      }
    };
    // Show an answer within 6 seconds; a slow network keeps the scan on the phone and the answer comes later.
    const sending = submitScan(q);
    const first = await Promise.race([sending, new Promise<null>((r) => window.setTimeout(() => r(null), 6000))]);
    if (first) handle(first, false);
    else {
      handle({ ok: false, reason: 'offline' }, false);
      void sending.then((out) => { if (out.ok || out.reason === 'refused') handle(out, true); });
    }
    void loadLines();
  }

  const onText = (text: string) => {
    const now = Date.now();
    if (text === lastRef.current.text && now - lastRef.current.at < SAME_CARD_MS) return;  // same card still in front of the camera
    lastRef.current = { text, at: now };
    const token = tokenFromQr(text);
    if (!token) { show({ tone: 'bad', title: t('not_our_card'), detail: t('not_our_card_hint'), who: null, time: null, chips: [] }, 'x' + now); return; }
    void record(qrText(token), 'qr');
  };
  const onTextRef = useRef(onText);
  onTextRef.current = onText;

  // ---------- camera ----------
  const stopCam = useCallback(() => {
    if (loopRef.current) { window.clearTimeout(loopRef.current); loopRef.current = null; }
    streamRef.current?.getTracks().forEach((tr) => tr.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  const startCam = useCallback(async () => {
    unlockAudio();
    wantCam.current = true;
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) { setCam('insecure'); return; }
    setCam('starting');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } });
      stopCam();
      streamRef.current = stream;
      const v = videoRef.current!;
      v.srcObject = stream;
      v.setAttribute('playsinline', 'true');
      await v.play();
      setCam('on');
      type BD = { detect: (s: CanvasImageSource) => Promise<{ rawValue: string }[]> };
      const BDC = (window as unknown as { BarcodeDetector?: { new(o: { formats: string[] }): BD; getSupportedFormats?: () => Promise<string[]> } }).BarcodeDetector;
      let detector: BD | null = null;
      if (BDC) { try { const f = await BDC.getSupportedFormats?.(); if (!f || f.includes('qr_code')) detector = new BDC({ formats: ['qr_code'] }); } catch { detector = null; } }
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      const tick = async () => {
        if (!streamRef.current) return;
        try {
          if (v.readyState >= 2 && !document.hidden) {
            let text: string | null = null;
            if (detector) {
              const codes = await detector.detect(v);
              text = codes[0]?.rawValue ?? null;
            } else if (ctx && v.videoWidth) {
              const scale = Math.min(1, 720 / Math.max(v.videoWidth, v.videoHeight));
              canvas.width = Math.round(v.videoWidth * scale); canvas.height = Math.round(v.videoHeight * scale);
              ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
              const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
              text = jsQR(img.data, img.width, img.height, { inversionAttempts: 'attemptBoth' })?.data ?? null;
            }
            if (text) onTextRef.current(text);
          }
        } catch { detector = null; /* fall back to jsQR next time */ }
        loopRef.current = window.setTimeout(() => void tick(), 140);
      };
      void tick();
    } catch (e) {
      const n = (e as DOMException)?.name;
      setCam(n === 'NotAllowedError' || n === 'SecurityError' ? 'denied' : n === 'NotFoundError' || n === 'OverconstrainedError' ? 'nocam' : 'error');
      wantCam.current = false;
    }
  }, [stopCam]);

  // Start the camera straight away when permission was already given; stop it when leaving.
  useEffect(() => {
    let live = true;
    const perms = (navigator as Navigator & { permissions?: Permissions }).permissions;
    perms?.query({ name: 'camera' as PermissionName }).then((p) => { if (live && p.state === 'granted') void startCam(); }).catch(() => undefined);
    return () => { live = false; wantCam.current = false; stopCam(); };
  }, [startCam, stopCam]);

  // Phone screen off / app in background: release the camera, take it back when visible again.
  useEffect(() => {
    const vis = () => {
      if (document.hidden) { if (streamRef.current) { stopCam(); setCam('off'); wantCam.current = true; } }
      else if (wantCam.current && !streamRef.current) void startCam();
    };
    document.addEventListener('visibilitychange', vis);
    return () => document.removeEventListener('visibilitychange', vis);
  }, [startCam, stopCam]);

  // Keep the screen awake while scanning.
  useEffect(() => {
    if (cam !== 'on') return;
    type WL = { release: () => Promise<void> };
    let lock: WL | null = null;
    const nav = navigator as Navigator & { wakeLock?: { request: (k: 'screen') => Promise<WL> } };
    const get = () => { if (!document.hidden) nav.wakeLock?.request('screen').then((l) => { lock = l; }).catch(() => undefined); };
    get();
    document.addEventListener('visibilitychange', get);
    return () => { document.removeEventListener('visibilitychange', get); void lock?.release().catch(() => undefined); };
  }, [cam]);

  // ---------- typing an employee number (lost or damaged card) ----------
  function submitTyped(ev: FormEvent) {
    ev.preventDefault();
    unlockAudio();
    const c = typed.trim().toUpperCase();
    if (!c) return;
    const who = findLocal(c);
    const go = () => { closeModal(); setTyped(''); void record(c, 'number'); };
    if (!who) { go(); return; }
    openModal(
      <>
        <h2>{t('confirm_worker')}</h2>
        <div className="res-who"><Photo who={who} size={96} /><div><div className="big">{who.name}</div><div className="muted">{who.code}{who.trade ? ` · ${who.trade}` : ''}</div></div></div>
        <p className="small muted">{t('confirm_worker_hint')}</p>
        <div className="row"><button className="btn" style={{ flex: 1 }} onClick={go}>{t('record_scan')}</button><button className="btn ghost" onClick={closeModal}>{t('cancel')}</button></div>
      </>,
    );
  }

  async function sendNow() {
    setSyncing(true);
    await syncQueue(uid).catch(() => 0);
    setSyncing(false);
    void loadLines();
  }

  if (!sites.length) return <><PageHead title={t('nav_scan')} /><Empty card title={t('no_scan_site_title')}>{t('no_scan_site_body')}</Empty></>;

  const camMsg: Record<typeof cam, string> = {
    off: t('cam_off'), starting: t('cam_starting'), on: t('cam_on'), denied: t('cam_denied'), nocam: t('cam_none'),
    insecure: t('cam_insecure'), error: t('cam_error'),
  };
  const failedN = lines.filter((l) => l.failed).length;

  return (
    <>
      <PageHead title={t('nav_scan')} sub={site ? <><Icon name="site" className="ico-inline" /> {site.name}{site.city ? ` · ${site.city}` : ''}</> : null}>
        {online ? <Pill tone="ok" icon="●">{t('online')}</Pill> : <Pill tone="warn" icon="!">{t('offline')}</Pill>}
        {sites.length > 1 && (
          <select value={siteId} onChange={(e) => setSiteId(e.target.value)} aria-label={t('gate_site')}>
            {sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        )}
      </PageHead>

      <div className="scan-grid">
        <div className="stack" style={{ gap: 12 }}>
          <div className={`camwrap ${cam === 'on' ? 'on' : ''} ${flash ? 'flash-' + flash : ''}`}>
            <video ref={videoRef} muted playsInline aria-label={t('camera')} />
            <div className="reticle" aria-hidden="true" />
            {cam !== 'on' && (
              <div className="cam-start">
                <button className="btn bigbtn" onClick={() => void startCam()} disabled={cam === 'starting' || cam === 'insecure'}><Icon name="camera" />{cam === 'starting' ? t('cam_starting') : t('start_camera')}</button>
              </div>
            )}
            <div className="camsg" role="status">{camMsg[cam]}</div>
          </div>
          <div className="row" style={{ flexWrap: 'nowrap' }}>
            <form className="typed" onSubmit={submitTyped}>
              <span className="ifield"><Icon name="keyboard" /><input type="text" inputMode="text" autoCapitalize="characters" autoComplete="off" dir="ltr" placeholder={t('type_number_ph')} value={typed} onChange={(e) => setTyped(e.target.value)} aria-label={t('type_number')} /></span>
              <button className="btn ghost" type="submit" disabled={!typed.trim()}>{t('record')}</button>
            </form>
            {cam === 'on' && <button className="btn ghost" onClick={() => { wantCam.current = false; stopCam(); setCam('off'); }} aria-label={t('stop_camera')}><Icon name="cross" /></button>}
          </div>
        </div>

        <div className="stack" style={{ gap: 12 }}>
          {shown ? (
            <div className={`res big-res ${shown.tone}`} aria-live="assertive" key={shown.key} data-punch-card>
              {shown.who ? <Photo who={shown.who} size={88} /> : <span className="res-ic" aria-hidden="true"><Icon name={shown.tone === 'bad' ? 'warn' : 'card'} /></span>}
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="res-title">{shown.title}</div>
                {shown.who && <div className="res-name">{shown.who.name}</div>}
                {shown.who && <div className="muted small">{shown.who.code}{shown.who.trade ? ` · ${shown.who.trade}` : ''}</div>}
                {shown.detail && <div className="small" style={{ marginTop: 6 }}>{shown.detail}</div>}
                {shown.chips.length > 0 && <div style={{ marginTop: 6 }}>{shown.chips.map((c) => <span key={c} className="chip warn">{c}</span>)}</div>}
              </div>
              {shown.time && <Punch><TimeText text={shown.time} /></Punch>}
            </div>
          ) : (
            <div className="res info"><span className="res-ic" aria-hidden="true"><Icon name="scan" /></span><div><div className="res-title">{t('ready_to_scan')}</div><div className="small muted">{t('ready_to_scan_hint')}</div></div></div>
          )}

          <div className={`syncline ${pend.waiting + pend.failed ? 'warn' : 'ok'}`}>
            <Icon name={pend.waiting ? 'refresh' : 'ok'} />
            <span className="grow">{pend.waiting ? t('n_waiting', { n: pend.waiting }) : t('all_sent')}{failedN > 0 ? ` · ${t('n_not_saved', { n: failedN })}` : ''}</span>
            {pend.waiting > 0 && <button className="btn sm ghost" onClick={() => void sendNow()} disabled={syncing || !online}>{syncing ? t('sending') : t('send_now')}</button>}
          </div>
          <div className="small muted">
            {roster ? t('roster_info', { n: roster.workers.filter((w) => w.status === 'active').length, time: fmtT(minAt(roster.fetchedAt)) }) : rosterErr ? t('roster_missing') : t('loading')}
            {online && <> · <button className="linkbtn" onClick={() => void loadRoster(true)}>{t('update')}</button></>}
          </div>

          <div className="card" style={{ padding: 14 }}>
            <div className="card-h" style={{ marginBottom: 8 }}><h3>{t('scans_today_phone')}</h3><span className="small muted num">{lines.length}</span></div>
            {lines.length === 0 ? <p className="small muted">{t('no_scans_yet')}</p> : (
              <div className="slist">
                {lines.slice(0, 60).map((l) => (
                  <div key={l.id} className="sl-r">
                    {l.who ? <Photo who={l.who} size={34} /> : <span className="wphoto ph-i" style={{ width: 34, height: 34 }} aria-hidden="true">?</span>}
                    <span className="grow" style={{ minWidth: 0 }}><b>{l.who?.name ?? (l.code.startsWith('ATS:') ? t('unknown_card') : l.code || t('unknown_card'))}</b><small className="muted">{l.who?.code}{l.failed ? ` · ${l.failed}` : ''}</small></span>
                    <span className={`badge ${l.tone}`}>{l.action}</span>
                    <span className="num small muted">{fmtT(minAt(l.at))}</span>
                    {l.failed && <button className="iconbtn" aria-label={t('remove')} onClick={() => void queueRemove(l.id)}><Icon name="trash" /></button>}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
