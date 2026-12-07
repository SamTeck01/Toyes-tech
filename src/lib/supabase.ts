import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/** True once the Supabase project's URL and public key are set in the environment. */
export const isCloudConfigured = Boolean(url && key);

/** Tells the app when the server can't be reached, so pages can show "connection problem" instead of empty data. */
export type NetStatus = "up" | "down";
const announce = (s: NetStatus) => window.dispatchEvent(new CustomEvent<NetStatus>("toyes-net", { detail: s }));
const trackedFetch: typeof fetch = async (input, init) => {
  try {
    const res = await fetch(input, init);
    announce(res.status >= 500 ? "down" : "up");
    return res;
  } catch (e) {
    announce("down");
    throw e;
  }
};

export const supabase: SupabaseClient | null = isCloudConfigured
  ? createClient(url!, key!, {
      auth: { persistSession: true, autoRefreshToken: true, storageKey: "toyes-pos-auth" },
      global: { fetch: trackedFetch },
    })
  : null;

/** Usernames have no rules: case, spaces and symbols are ignored when matching ("Tolu Ade" = "toluade"). */
export const usernameKey = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Sign in with a username or an email. Supabase Auth needs an email, so usernames map to an internal one. */
export const staffEmail = (login: string) => {
  const v = login.trim().toLowerCase();
  return v.includes("@") ? v : `${usernameKey(v)}@staff.toyestech.app`;
};

const callLogin = async (body: Record<string, unknown>) => {
  if (!supabase) throw new Error("Not connected to the cloud yet.");
  const { data, error } = await supabase.functions.invoke("login", { body });
  if (error) {
    let msg = "Couldn't sign in. Check your internet and try again.";
    try { msg = (await (error as { context?: Response }).context?.json())?.error ?? msg; } catch { /* keep default */ }
    throw new Error(msg);
  }
  return data as { access_token?: string; refresh_token?: string; needs_code?: boolean; ticket?: string; sent_to?: string };
};

const applyTokens = async (d: { access_token?: string; refresh_token?: string }) => {
  try { localStorage.removeItem("toyes-signed-out"); } catch { /* ignore */ }
  const { error } = await supabase!.auth.setSession({ access_token: d.access_token!, refresh_token: d.refresh_token! });
  if (error) throw new Error(error.message);
  const { data: u } = await supabase!.auth.getUser();
  return u.user!;
};

export type SignInResult = { user: Awaited<ReturnType<typeof applyTokens>> } | { needsCode: true; ticket: string; sentTo: string };

/**
 * Sign a staff member in with their username or their own email. Checked on the server (no one can look up
 * emails from usernames; 20 wrong passwords locks a login for 15 minutes). On HQ, managers and the owner
 * may be asked for a 6-digit code sent to their email: finish with verifyLoginCode.
 */
export const signInStaff = async (login: string, password: string, place: "hq" | "pos" = "hq"): Promise<SignInResult> => {
  const d = await callLogin({ login: login.trim(), password, place });
  if (d.needs_code) return { needsCode: true, ticket: d.ticket!, sentTo: d.sent_to ?? "your email" };
  return { user: await applyTokens(d) };
};

export const verifyLoginCode = async (ticket: string, code: string) => applyTokens(await callLogin({ ticket, code }));

/** Set when a person taps Sign out (HQ or POS). The POS only leaves the selling screen for a deliberate sign-out. */
export const markDeliberateSignOut = () => {
  try { localStorage.setItem("toyes-signed-out", String(Date.now())); localStorage.removeItem("toyes-pos-auth"); } catch { /* ignore */ }
};
export const takeDeliberateSignOut = () => {
  try { const v = localStorage.getItem("toyes-signed-out"); localStorage.removeItem("toyes-signed-out"); return !!v; } catch { return false; }
};
