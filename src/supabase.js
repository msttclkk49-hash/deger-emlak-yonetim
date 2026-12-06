import { createClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
const rememberKey = "deger-emlak-remember-session";

// Supabase handles and refreshes the access token. Only its storage location changes.
export function setRememberMePreference(remember) {
  localStorage.setItem(rememberKey, remember ? "persistent" : "session");
}

const authStorage = {
  getItem(storageKey) {
    const mode = localStorage.getItem(rememberKey);
    if (mode === "session") return sessionStorage.getItem(storageKey);
    return localStorage.getItem(storageKey) ?? sessionStorage.getItem(storageKey);
  },
  setItem(storageKey, value) {
    const remember = localStorage.getItem(rememberKey) !== "session";
    const selected = remember ? localStorage : sessionStorage;
    const other = remember ? sessionStorage : localStorage;
    selected.setItem(storageKey, value);
    other.removeItem(storageKey);
  },
  removeItem(storageKey) {
    localStorage.removeItem(storageKey);
    sessionStorage.removeItem(storageKey);
  },
};

export const supabase = url && key
  ? createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true, storage: authStorage } })
  : null;
