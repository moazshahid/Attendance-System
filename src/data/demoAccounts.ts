// The demo sign-in accounts created by supabase/seed.sql (password Test@1234).
// Listed on the sign-in page while VITE_SHOW_DEMO_ACCOUNTS is not "false".
import type { Role } from '../lib/types';

export const TEST_PASSWORD = 'Test@1234';
export const DEMO_ACCOUNTS: { email: string; role: Role; scope: string }[] = [
  { email: 'owner@nec.test', role: 'owner', scope: 'All offices' },
  { email: 'hr@nec.test', role: 'hr', scope: 'All offices' },
  { email: 'manager.a@nec.test', role: 'manager', scope: 'North Site + Warehouse' },
  { email: 'manager.b@nec.test', role: 'manager', scope: 'South Site' },
  { email: 'supervisor@nec.test', role: 'supervisor', scope: 'Workshop' },
  { email: 'gatekeeper@nec.test', role: 'gatekeeper', scope: 'North Site' },
  { email: 'viewer@nec.test', role: 'viewer', scope: 'South Site' },
  { email: 'employee@nec.test', role: 'employee', scope: 'South Site' },
];
export const ROLE_HUE: Record<Role, number> = { owner: 38, hr: 262, manager: 215, supervisor: 170, gatekeeper: 12, viewer: 290, employee: 145 };
