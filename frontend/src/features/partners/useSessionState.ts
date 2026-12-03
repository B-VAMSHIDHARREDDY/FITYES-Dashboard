import { type Dispatch, type SetStateAction, useEffect, useState } from "react";

/**
 * useState that survives leaving the page for the rest of the browser tab's session, so going from the
 * partner list to a partner and back keeps filters, sort and page. Storage failures fall back to plain state.
 */
export function useSessionState<T>(key: string, initial: T): [T, Dispatch<SetStateAction<T>>] {
  const storageKey = `fityes:${key}`;
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = sessionStorage.getItem(storageKey);
      return raw === null ? initial : (JSON.parse(raw) as T);
    } catch {
      return initial;
    }
  });
  useEffect(() => {
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(value));
    } catch {
      /* private mode / quota: keep the in-memory value */
    }
  }, [storageKey, value]);
  return [value, setValue];
}
