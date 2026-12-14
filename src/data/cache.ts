// A small copy of the signed-in person's start-up data, kept on the device so the app can
// still open (for the gate scanner) when there is no internet. Attendance is not kept here.
import type { Holiday, Profile, Settings, Site } from '../lib/types';

export interface Boot { at: number; profile: Profile; settings: Settings; sites: Site[]; holidays: Holiday[] }

const key = (userId: string) => `att-boot:${userId}`;

export function saveBoot(b: Boot) {
  try { localStorage.setItem(key(b.profile.id), JSON.stringify(b)); } catch { /* storage full or blocked */ }
}
export function loadBoot(userId: string): Boot | null {
  try {
    const s = localStorage.getItem(key(userId));
    return s ? (JSON.parse(s) as Boot) : null;
  } catch { return null; }
}
export function clearBoot(userId: string) {
  try { localStorage.removeItem(key(userId)); } catch { /* storage blocked */ }
}

/** The user id of the session saved on this device (readable without internet). */
export function storedUserId(): string | null {
  for (const store of [localStorage, sessionStorage]) {
    try {
      const raw = store.getItem('att-auth');
      if (!raw) continue;
      const s = JSON.parse(raw) as { user?: { id?: string } };
      if (s?.user?.id) return s.user.id;
    } catch { /* not readable */ }
  }
  return null;
}
