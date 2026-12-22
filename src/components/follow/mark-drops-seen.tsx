"use client";
import { useEffect, useRef } from "react";
import { markDropsSeen } from "@/server/actions/follow";

/** Opening the page of a home counts as seeing its price drop. */
export function MarkDropsSeen({ propertyId }: { propertyId: number }) {
  const done = useRef(false);
  useEffect(() => {
    if (done.current) return;
    done.current = true;
    void markDropsSeen(propertyId);
  }, [propertyId]);
  return null;
}
