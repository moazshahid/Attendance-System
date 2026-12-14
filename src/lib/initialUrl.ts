// The address the app was opened with, read before Supabase removes the sign-in details from
// it. Imported first in main.tsx. Used by the Welcome page to tell an expired invitation link
// apart from a working one.
const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
const query = new URLSearchParams(window.location.search);
const pick = (k: string) => hash.get(k) ?? query.get(k);

export const initialLink = {
  /** 'invite' | 'recovery' | 'signup' | 'magiclink' when opened from an email link. */
  type: pick('type'),
  /** Set when the link did not work (for example 'otp_expired'). */
  errorCode: pick('error_code') ?? pick('error'),
  errorText: pick('error_description'),
};
