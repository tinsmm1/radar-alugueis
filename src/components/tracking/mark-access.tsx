"use client";
import { useEffect } from "react";
import { ACCESS_COOKIE, readAccess } from "@/domain/access";

/** Records this access after the page was rendered with the previous one. */
export function MarkAccess() {
  useEffect(() => {
    const raw = document.cookie.split("; ").find((c) => c.startsWith(`${ACCESS_COOKIE}=`))?.slice(ACCESS_COOKIE.length + 1);
    document.cookie = `${ACCESS_COOKIE}=${readAccess(raw, Date.now()).value}; path=/; max-age=31536000; samesite=lax`;
  }, []);
  return null;
}
