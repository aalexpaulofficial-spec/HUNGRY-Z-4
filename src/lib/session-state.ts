import { useEffect, useState, type Dispatch, type SetStateAction } from "react";

/** Small route UI snapshots survive dashboard → secondary page → Back and refresh. */
export function useSessionState<T>(key: string, initialValue: T, isValid?: (value: unknown) => value is T): [T, Dispatch<SetStateAction<T>>] {
  const [value, setValue] = useState<T>(() => {
    if (typeof window === "undefined") return initialValue;
    try {
      const saved = window.localStorage.getItem(key) ?? window.sessionStorage.getItem(key);
      if (saved == null) return initialValue;
      const parsed: unknown = JSON.parse(saved);
      const valid = !isValid || isValid(parsed);
      if (valid) {
        try { window.localStorage.setItem(key, saved); } catch { /* Keep legacy tab state if durable storage is unavailable. */ }
      }
      return valid ? (parsed as T) : initialValue;
    } catch {
      try {
        const saved = window.sessionStorage.getItem(key);
        if (saved == null) return initialValue;
        const parsed: unknown = JSON.parse(saved);
        return !isValid || isValid(parsed) ? (parsed as T) : initialValue;
      } catch { return initialValue; }
    }
  });

  useEffect(() => {
    const serialized = JSON.stringify(value);
    try { window.localStorage.setItem(key, serialized); }
    catch {
      try { window.sessionStorage.setItem(key, serialized); }
      catch { /* Storage is optional; a full or disabled store must not block the dashboard. */ }
    }
  }, [key, value]);

  return [value, setValue];
}

export function clearSessionState(...keys: string[]) {
  try {
    keys.forEach((key) => {
      try { window.localStorage.removeItem(key); } catch { /* Storage is optional. */ }
      try { window.sessionStorage.removeItem(key); } catch { /* Storage is optional. */ }
    });
  } catch {
    // Storage is optional; authentication sign-out still proceeds.
  }
}
