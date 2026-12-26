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
  halfBelow: number; otBlock: number; workDays: boolean[];
  /** Payroll (the salary sheet): days a monthly package is divided by (26). */
  payDays: number;
  /** Overtime minutes a day that Basic already pays for, when the package says so (120 = 2 hours). */
  dailyOtMin: number;
  /** Overtime hours count this many times (1.25). */
  otRate: number;
  /** Holiday and Friday hours are paid at (Basic + Transport + Housing) divided by this (260). */
  holidayDivisor: number;
}
export interface Settings {
  companyName: string; companyNameAr: string; codePrefix: string; timezone: string; dupMinutes: number; rules: Rules;
}

export type SiteType = 'office' | 'camp' | 'yard' | 'workshop' | 'project' | 'rental';
export interface Site { id: string; name: string; city: string; active: boolean; sort: number; type: SiteType; client: string }

/** The visa company a person is under (DXB, AUH, NEC-TECH, ARBAB). */
export interface Company { id: string; code: string; name: string; sort: number; active: boolean }
export interface Designation { id: string; name: string; nameAr: string; sort: number; active: boolean }

export interface Worker {
  id: number; code: string; name: string; siteId: string; trade: string; kind: 'worker' | 'employee';
  idNumber: string | null; phone: string | null; photoPath: string | null;
  status: 'active' | 'left'; joinedOn: string | null; leftOn: string | null; note: string | null;
  companyId: string | null; designationId: string | null; paySection: PaySection;
}
/** The block of the salary sheet a person is in. */
export type PaySection = 'office' | 'site';

/** A monthly salary package (AED), from its start month until the next package. */
export interface Package {
  id: number; workerId: number; starts: string; // 'YYYY-MM'
  basic: number; transport: number; housing: number; mess: number;
  /** Basic includes 2 overtime hours a day (the sheet's 273 hours a month). */
  otInBasic: boolean;
  contractSalary: number; wps: number; note: string | null;
}
/** What the accounts team types for one person in one month. */
export interface PayEntry {
  w: number; training: number; insurance: number; advance: number; messDed: number;
  adjPlus: number; adjMinus: number; paid: number; wps: number | null; cash: number | null; difference: number | null; remark: string;
}
/** A value typed in place of the one from attendance, for one person at one site in one month. */
export interface LineOverride { w: number; site: string; days: number | null; messDays: number | null; extraOt: number | null; holidayOt: number | null }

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
