import { supabase, signInStaff, markDeliberateSignOut } from "@/lib/supabase";
import { getMeta, setMeta, localDb, type LocalStaff } from "./localdb";
import { setDevice, sendNow, syncNow, getDevice, configureServer } from "./engine";
import { supabaseServer } from "./supabaseServer";

/** The account signed in on this till (owner or store manager). Cached so the till works offline. */
export type Me = LocalStaff & { store_name?: string | null };

export const getMe = () => getMeta<Me | null>("me", null);

const friendly = (msg: string) =>
  /invalid login credentials/i.test(msg) ? "Wrong username or password."
  : /failed to fetch|network/i.test(msg) ? "No internet. The first sign-in on a till needs internet."
  : msg;

export const signIn = async (username: string, password: string): Promise<Me> => {
  if (!supabase) throw new Error("The POS isn't connected to the cloud yet.");
  let r;
  try {
    r = await signInStaff(username, password, "pos");
  } catch (e) {
    throw new Error(friendly((e as Error).message));
  }
  if (!("user" in r)) throw new Error("Unexpected sign-in step. Try again.");
  return loadMe(r.user.id);
};

/** Turn a signed-in account into the POS user. The person who signs in is also the first cashier: no PIN needed. */
const loadMe = async (userId: string): Promise<Me> => {
  if (!supabase) throw new Error("Not connected.");
  const { data: staff, error: e2 } = await supabase.from("staff").select("id,full_name,username,role,store_id,pin_hash,active").eq("id", userId).single();
  if (e2) throw new Error(friendly(e2.message)); // network trouble: stay signed in, try again later
  if (!staff) {
    await supabase.auth.signOut();
    throw new Error("This account isn't set up as staff yet.");
  }
  if (!staff.active) {
    await supabase.auth.signOut();
    throw new Error("This account has been deactivated.");
  }
  const me: Me = staff;
  await setMeta("me", me);
  await setMeta("cashier", me);
  configureServer(supabaseServer);
  return me;
};

/** Already signed in to HQ in this browser? Use that session instead of asking again. */
export const resumeFromSession = async (): Promise<Me | null> => {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  if (!data.session) return null;
  try {
    return await loadMe(data.session.user.id);
  } catch {
    return null;
  }
};

export const listStores = async () => {
  if (!supabase) return [];
  const { data, error } = await supabase.from("stores").select("id,code,name").eq("active", true).order("name");
  if (error) throw new Error(friendly(error.message));
  return data ?? [];
};

/** Link this laptop to a store. Needs internet once; after that the till works offline. */
export const setupTill = async (store: { id: string; code: string; name: string }, tillName: string) => {
  if (!supabase) throw new Error("Not connected.");
  const existing = await getDevice();
  const deviceId = existing?.store_id === store.id ? existing.device_id : crypto.randomUUID();
  const { data, error } = await supabase.rpc("register_device", { p_device_id: deviceId, p_store_id: store.id, p_name: tillName });
  if (error) throw new Error(friendly(error.message));
  if (existing && existing.store_id !== store.id) {
    // Another store's products and parked sales must never be sold from here.
    await localDb.transaction("rw", localDb.products, localDb.inventory, async () => { await localDb.products.clear(); await localDb.inventory.clear(); });
    await setMeta("held", []);
  }
  await setDevice({ device_id: deviceId, device_code: data.code, store_id: store.id, store_code: store.code, store_name: store.name });
  await setMeta("receipt_seq", existing?.store_id === store.id ? await getMeta("receipt_seq", 0) : 0);
  await sendNow(); // a sync already under way may be fetching the old store's products, so go round again
};

/**
 * HQ moved this person to another store? Make this till sell for that store too, or the server refuses their sales.
 * Sales already made go up first, under the store they were made in. The owner sells for any store, so never moves a till.
 * Gives the new store's name when the till moved.
 */
export const followStore = async (): Promise<string | null> => {
  const [me, device] = await Promise.all([getMe(), getDevice()]);
  if (!supabase || !me || !device || me.role === "super_admin" || !navigator.onLine) return null;
  const { data } = await supabase.from("staff").select("store_id").eq("id", me.id).maybeSingle();
  if (!data?.store_id) return null;
  if (data.store_id !== me.store_id) await setMeta("me", { ...me, store_id: data.store_id });
  if (data.store_id === device.store_id) return null;
  const waiting = () => localDb.outbox.filter((o) => !o.failed).count();
  if (await waiting()) { await syncNow(); if (await waiting()) return null; }
  const store = (await listStores()).find((s) => s.id === data.store_id);
  if (!store) return null;
  await setupTill(store, "Front counter");
  return store.name;
};

/** Sign the till out. Refuses while sales are waiting to sync, so nothing can be lost. */
export const signOutTill = async () => {
  const waiting = await localDb.outbox.count();
  if (waiting > 0) throw new Error(`${waiting} sale(s) still waiting to sync. Connect to the internet first.`);
  markDeliberateSignOut();
  await setMeta("cashier", null);
  await setMeta("me", null);
  await supabase?.auth.signOut({ scope: "local" });
};

export const getCashier = () => getMeta<LocalStaff | null>("cashier", null);
export const setCashier = (s: LocalStaff | null) => setMeta("cashier", s);
