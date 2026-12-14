// The QR code printed on each worker's card. It holds only a random token ("ATS:" + 32
// characters) that the server looks up, so a card cannot be made up from an employee number.
// Replacing a card makes a new token; the old card is then refused at the gate.
import qrcode from 'qrcode-generator';

export const qrText = (token: string) => `ATS:${token}`;

/** The token inside a scanned QR code, or null if it is not one of our cards. */
export function tokenFromQr(text: string): string | null {
  const m = /^ATS:([0-9a-f]{32})$/i.exec(String(text || '').trim());
  return m ? m[1].toLowerCase() : null;
}

/** QR code as an SVG path (prints sharply at any size). */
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
