"use client";
import { useEffect, useState } from "react";

export function NetworkStatus() {
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    const update = () => setOffline(!navigator.onLine);
    update(); window.addEventListener("online", update); window.addEventListener("offline", update);
    return () => { window.removeEventListener("online", update); window.removeEventListener("offline", update); };
  }, []);
  return offline ? <p role="status" className="border-b bg-amber-500/15 px-4 py-2 text-sm">You appear to be offline. Server saves and sign-in may fail. Keep your editor open and download unsaved work.</p> : null;
}
