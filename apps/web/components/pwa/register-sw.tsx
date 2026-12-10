"use client";

import { useEffect } from "react";
import { SW_URL } from "@/lib/push";

/**
 * Registers the service worker (installable app, offline page, push) in production builds.
 * Development only registers it when someone turns on push in Settings → Notifications.
 */
export function RegisterServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    const register = () => void navigator.serviceWorker.register(SW_URL, { scope: "/" }).catch(() => undefined);
    if (document.readyState === "complete") register();
    else window.addEventListener("load", register, { once: true });
  }, []);
  return null;
}
