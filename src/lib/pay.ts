// Money formatting. Pay itself is worked out by the salary sheet (src/lib/payroll.ts).
import { t } from '../i18n';

/** 1,234.50 — two decimals, Western digits so amounts line up and copy into Excel. */
export const money = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const moneyLabel = (n: number) => `${t('currency')} ${money(n)}`;
