// Shared types. Dates are 'YYYY-MM-DD' in the company time zone; times of day are minutes
// after that day's midnight (480 = 8:00 AM, 1500 = 1:00 AM the next morning).

export type Role = 'owner' | 'admin' | 'supervisor' | 'reception';
export type Perm = 'scan' | 'view' | 'edit' | 'workers' | 'export';

export interface Profile {
  id: string; email: string; name: string; role: Role;
  allSites: boolean; sites: string[];
  scan: boolean; view: boolean; edit: boolean; workers: boolean; export: boolean;
  lang: 'en' | 'ar'; active: boolean; lastSeen: string | null; createdAt: string | null;
}
export interface PersonStatus { confirmed: boolean; lastSignIn: string | null }

export interface Rules {
  shiftStart: number; lateAfter: number; normalMin: number; breakMin: number; autoBreakAfter: number;
  halfBelow: number; otBlock: number; rateWork: number; rateOff: number; workDays: boolean[];
}
export interface Settings {
  companyName: string; companyNameAr: string; codePrefix: string; timezone: string; dupMinutes: number; rules: Rules;
}

export interface Site { id: string; name: string; city: string; active: boolean; sort: number }

export interface Worker {
  id: number; code: string; name: string; siteId: string; trade: string; kind: 'worker' | 'employee';
  idNumber: string | null; phone: string | null; photoPath: string | null;
  status: 'active' | 'left'; joinedOn: string | null; leftOn: string | null; note: string | null;
}

/** Pay per hour (AED), normal and overtime. */
export interface Rate { hourly: number; ot: number }

export interface Holiday { id: string; name: string; from: string; to: string; yearly: boolean; sites: string[] | null }

/** One worker's day as stored. in/out are minutes after the day's midnight (company time). */
export interface Att {
  w: number; d: string; kind: 'work' | 'leave' | 'absent'; leave: string | null;
  inAt: string | null; outAt: string | null; in: number | null; out: number | null;
  inSite: string | null; outSite: string | null; inSrc: string | null; outSrc: string | null;
  edited: boolean; note: string | null;
}

export interface LogEntry {
  id: number; w: number; d: string; before: Record<string, unknown> | null; after: Record<string, unknown> | null;
  reason: string; byName: string | null; at: string;
}

export type ScanAction = 'in' | 'out' | 'back_in' | 'duplicate' | 'unknown' | 'replaced' | 'left';
export interface ScanRow {
  id: string; workerId: number | null; siteId: string | null; action: ScanAction; at: string;
  offline: boolean; method: 'qr' | 'number'; otherSite: boolean; byName: string | null;
}

export type DayKind = 'work' | 'off' | 'holiday';
export type Status = 'present' | 'late' | 'half' | 'absent' | 'leave' | 'holiday' | 'off' | 'missing' | 'onsite' | 'notin' | 'future' | 'workedoff' | 'notyet';

export interface DayCalc {
  w: Worker; date: string; kind: DayKind; holiday: Holiday | null; rec?: Att;
  status: Status; paid: number; inMin: number | null; outMin: number | null;
  breakMin: number; netMin: number; normalMin: number; otMin: number; late: boolean; onsite: boolean; missing: boolean;
}

export interface MonthTotals {
  present: number; late: number; half: number; absent: number; leave: number; holiday: number; missing: number;
  worked: number; workDays: number; paid: number; normal: number; otWork: number; otOff: number; ot: number; total: number;
}
export interface Sheet { days: DayCalc[]; t: MonthTotals }
