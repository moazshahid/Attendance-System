// Shared types. Times of day are minutes after midnight in company time (480 = 8:00 AM).

export type Role = 'owner' | 'hr' | 'manager' | 'supervisor' | 'gatekeeper' | 'viewer' | 'employee';
export type PermKey = 'loc' | 'ot' | 'exp' | 'apr' | 'scan';
export type Perms = Record<PermKey, number | boolean>;

export interface Rules {
  shiftStart: number; shiftEnd: number; lateAfter: number;
  breakStart: number; breakEnd: number; autoBreakAfter: number;
  normalMin: number; otBlock: number; otApproveAbove: number; halfBelow: number;
  rateWork: number; rateOff: number; workDays: boolean[];
}

export interface Office { id: string; name: string; city: string; lat: number; lng: number; radius: number; managerId?: number | null; sort?: number }

export interface Employee {
  id: number; code: string; name: string; officeId: string; title: string;
  supId: number | null; idx: number; badgeVer: number; badgeOnly: boolean; perfect: boolean;
}

export interface Holiday { id: string; name: string; from: string; to: string; yearly: boolean; offices: 'all' | string[] }

export interface Loc { dist: number | null; src: string; lat?: number; lng?: number; by?: string }

export interface AttRecord {
  e: number; d: string; type: 'work' | 'leave' | 'absent'; leave?: string | null;
  in: number | null; out: number | null; bs: number | null; be: number | null;
  li: Loc | null; lo: Loc | null; src?: string | null; corrected?: boolean; photoFlag?: boolean; demo?: boolean;
}

export interface Decision { by: string; at: string; reason: string }
export interface Approval {
  id: string; type: 'corr' | 'ot'; emp: number; date: string;
  old?: { in: number | null; out: number | null } | null; nw?: { in: number | null; out: number | null } | null;
  reason?: string | null; status: 'pending' | 'approved' | 'rejected' | 'void'; created?: string | null; dec?: Decision | null;
}

export interface SignOff { by: string; at: string; sig: string }

export interface Scan {
  id: string; emp: number | null; date: string; t: number; kind: 'in' | 'out';
  by: string | null; byName: string; office: string | null; photo: string | null; sim: boolean;
  method: string; result: 'ok' | 'revoked' | 'invalid' | string; flag: boolean; dist: number | null;
  late?: boolean | null; outside?: boolean | null; ts?: number;
}

export interface Profile {
  id: string; email: string; name: string; role: Role; empId: number | null;
  offices: string[]; perms: Perms; note?: string | null; test?: boolean;
}

export type DayType = { t: 'work' | 'off' | 'holiday'; h?: Holiday | null };
export type Status = 'present' | 'late' | 'half' | 'absent' | 'leave' | 'holiday' | 'off' | 'missing' | 'live' | 'notin' | 'future' | 'workedoff';

export interface DayCalc {
  emp: Employee; date: string; dt: DayType; off: boolean; rec?: AttRecord;
  status: Status; paid: number; inMin: number | null; outMin: number | null;
  breakMin: number; netMin: number; normalMin: number; otFull: number; otMin: number; otPend: number;
  late: boolean; outside: boolean; live: boolean; missing: boolean; flags: string[];
  am: { in?: number | null; out?: number | null }; pm: { in?: number | null; out?: number | null };
  workday: boolean; leave?: string | null; otItem?: Approval;
}

export interface MonthTotals {
  normal: number; otWork: number; otOff: number; otPend: number; paid: number; present: number; late: number;
  absent: number; leave: number; half: number; holiday: number; missing: number; outside: number; worked: number; workDays: number;
  ot: number; total: number; wOT: number; wTotal: number;
}
export interface Sheet { days: DayCalc[]; t: MonthTotals }
