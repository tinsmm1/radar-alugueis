"use client";
import { useCallback, useEffect, useRef, useState } from "react";

const AHEAD = 3;

/**
 * Index of the photo on screen, with the next ones (and the previous) already downloaded: the
 * portal's image server takes ~0.5 s per photo, so waiting for the click made the arrows slow.
 * `eager` starts at once (listing page); cards start when the pointer or the focus reaches them.
 */
export function usePhotos(photos: readonly string[], eager = false) {
  const n = photos.length;
  const [i, setI] = useState(0);
  const [warm, setWarm] = useState(eager);
  const [loaded, setLoaded] = useState<string | null>(null);
  const kept = useRef(new Map<string, HTMLImageElement>());
  useEffect(() => {
    if (!warm || n < 2) return;
    for (const d of [...Array.from({ length: AHEAD }, (_, k) => k + 1), -1]) {
      const src = photos[(((i + d) % n) + n) % n];
      if (!src || kept.current.has(src)) continue;
      const img = new Image();
      img.referrerPolicy = "no-referrer";
      img.src = src;
      kept.current.set(src, img);
    }
  }, [i, n, photos, warm]);
  const go = useCallback((d: number) => {
    setWarm(true);
    setI((x) => (((x + d) % n) + n) % n);
  }, [n]);
  return { i, go, setI, warmUp: () => setWarm(true), loading: n > 1 && loaded !== null && loaded !== photos[i], onLoad: () => setLoaded(photos[i] ?? null) };
}

/** Smaller file of the same photo for thumbnails (only the portal's own resizer understands it). */
export const thumb = (src: string): string => (/^https:\/\/resizedimgs\.(zapimoveis|vivareal)\.com(\.br)?\//.test(src) ? src.replace(/dimension=\d+x\d+/, "dimension=240x180") : src);
