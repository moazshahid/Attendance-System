// Worker photos: shrink before upload, and short-lived links to show them.
import { useEffect, useState } from 'react';
import { supabase } from './supabase';

/** Square-crop and shrink a photo to a small JPEG (about 30-60 KB). */
export async function toSquareJpeg(file: Blob, size = 480): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  const side = Math.min(bmp.width, bmp.height);
  const sx = (bmp.width - side) / 2, sy = (bmp.height - side) / 2;
  const c = document.createElement('canvas');
  c.width = size; c.height = size;
  const g = c.getContext('2d')!;
  g.drawImage(bmp, sx, sy, side, side, 0, 0, size, size);
  bmp.close?.();
  return new Promise((ok, bad) => c.toBlob((b) => (b ? ok(b) : bad(new Error('photo'))), 'image/jpeg', 0.82));
}

const cache = new Map<string, { url: string; exp: number }>();
const waiting = new Map<string, Promise<string | null>>();

/** A signed link to a photo, reused until shortly before it expires. */
export async function photoUrl(path: string): Promise<string | null> {
  const hit = cache.get(path);
  if (hit && hit.exp > Date.now()) return hit.url;
  const w = waiting.get(path);
  if (w) return w;
  const p = (async () => {
    if (!supabase) return null;
    const { data, error } = await supabase.storage.from('worker-photos').createSignedUrl(path, 3600);
    if (error || !data?.signedUrl) return null;
    cache.set(path, { url: data.signedUrl, exp: Date.now() + 50 * 60 * 1000 });
    return data.signedUrl;
  })().finally(() => waiting.delete(path));
  waiting.set(path, p);
  return p;
}

/** Signed links for many photos at once (cards, lists). */
export async function photoUrls(paths: string[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const need = paths.filter((p) => { const h = cache.get(p); if (h && h.exp > Date.now()) { out[p] = h.url; return false; } return true; });
  for (let i = 0; i < need.length && supabase; i += 100) {
    const { data } = await supabase.storage.from('worker-photos').createSignedUrls(need.slice(i, i + 100), 3600);
    for (const d of data ?? []) {
      if (d.signedUrl && d.path) { out[d.path] = d.signedUrl; cache.set(d.path, { url: d.signedUrl, exp: Date.now() + 50 * 60 * 1000 }); }
    }
  }
  return out;
}

export function usePhoto(path: string | null | undefined): string | null {
  const [url, setUrl] = useState<string | null>(() => (path ? cache.get(path)?.url ?? null : null));
  useEffect(() => {
    let live = true;
    if (!path) { setUrl(null); return; }
    photoUrl(path).then((u) => { if (live) setUrl(u); }).catch(() => undefined);
    return () => { live = false; };
  }, [path]);
  return url;
}
