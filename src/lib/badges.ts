// Printed QR badges. The token carries a version number, so replacing a lost
// badge (badge_ver + 1) makes the old QR code stop working.
import qrcode from 'qrcode-generator';
import { db } from '../data/store';
import { hstr } from './format';
import type { Employee } from './types';

const badgeSig = (code: string, ver: number | string) => ('000000' + hstr('K9|' + code + '|' + ver).toString(16)).slice(-6);
export const badgeToken = (e: Employee, ver?: number) => {
  const v = ver == null ? e.badgeVer : ver;
  return `NECB:${e.code}:${v}:${badgeSig(e.code, v)}`;
};

export type BadgeCheck = { ok: true; emp: Employee } | { ok: false; reason: 'unreadable' | 'invalid' | 'revoked'; emp?: Employee };
export function parseBadge(text: string): BadgeCheck {
  const m = /^NECB:(NEC-\d{4}):(\d+):([0-9a-f]{6})$/.exec(String(text || '').trim());
  if (!m) return { ok: false, reason: 'unreadable' };
  const emp = db.EMPS.find((e) => e.code === m[1]);
  if (!emp || badgeSig(m[1], m[2]) !== m[3]) return { ok: false, reason: 'invalid' };
  if (+m[2] !== emp.badgeVer) return { ok: false, reason: 'revoked', emp };
  return { ok: true, emp };
}

/** QR code as an SVG path (no canvas needed, prints sharply). */
export function qrPath(text: string): { size: number; d: string } | null {
  try {
    const qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    const n = qr.getModuleCount(), m = 2;
    let d = '';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + m} ${r + m}h1v1h-1z`;
    return { size: n + 2 * m, d };
  } catch {
    return null;
  }
}
