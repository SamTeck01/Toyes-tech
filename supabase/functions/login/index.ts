// Staff sign-in by username OR their own email, with a 6-digit EMAIL code for managers and the owner on HQ.
//  * Step 1 {login, password, place}: checks the password. Cashiers and the POS get a session straight away.
//    Managers/owner signing in to HQ get {needs_code, ticket} and a code by email (if email is set up and
//    they have an email address; otherwise they get in with the password so nobody is ever locked out).
//  * Step 2 {ticket, code}: checks the code and hands over the session.
// The browser never learns anyone's email from a username. 20 wrong tries locks a login for 15 minutes.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { corsHeaders, json } from "./cors.ts";

const URL = Deno.env.get("SUPABASE_URL")!;
const admin = createClient(URL, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const anonClient = () => createClient(URL, Deno.env.get("SUPABASE_ANON_KEY")!, { auth: { persistSession: false } });
const RESEND = Deno.env.get("RESEND_API_KEY");
const FROM = Deno.env.get("EMAIL_FROM") ?? "Toyes Tech <onboarding@resend.dev>";
const MAX_FAILS = 20;
const LOCK_MINUTES = 15;
const CODE_MINUTES = 10;
const keyOf = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const WRONG = "Wrong username or password.";

const sha = async (s: string) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))).map((b) => b.toString(16).padStart(2, "0")).join("");
const sessionIdOf = (jwt: string) => { try { return JSON.parse(atob(jwt.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).session_id as string; } catch { return null; } };
const maskEmail = (e: string) => { const [u, d] = e.split("@"); return `${u.slice(0, 2)}${"•".repeat(Math.max(1, u.length - 2))}@${d}`; };

const markVerified = async (access: string, userId: string, hq: boolean) => {
  const sid = sessionIdOf(access);
  if (sid) await admin.from("verified_sessions").upsert({ session_id: sid, user_id: userId, hq });
};

const sendCode = async (to: string, code: string) => {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${RESEND}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: FROM, to: [to], subject: `${code} is your Toyes Tech sign-in code`,
      text: `Your Toyes Tech sign-in code is ${code}. It expires in ${CODE_MINUTES} minutes. If you didn't try to sign in, change your password.`,
      html: `<div style="font-family:Arial,sans-serif;color:#111"><p>Your Toyes Tech sign-in code:</p><p style="font-size:32px;font-weight:800;letter-spacing:6px">${code}</p><p style="color:#555">It expires in ${CODE_MINUTES} minutes. If you didn't try to sign in, change your password.</p></div>`,
    }),
  });
  if (!res.ok) throw new Error(`Email ${res.status}`);
};

const failAttempt = async (lockKey: string, attempt: { fails?: number } | null) => {
  const fails = (attempt?.fails ?? 0) + 1;
  const locked = fails >= MAX_FAILS;
  await admin.from("login_attempts").upsert({
    login: lockKey, fails: locked ? 0 : fails, updated_at: new Date().toISOString(),
    locked_until: locked ? new Date(Date.now() + LOCK_MINUTES * 60000).toISOString() : null,
  });
  return locked;
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const body = await req.json().catch(() => ({}));

    // ---- Step 2: the emailed code ----
    if (body.ticket) {
      const { data: row } = await admin.from("login_codes").select("*").eq("ticket", body.ticket).maybeSingle();
      if (!row || new Date(row.expires_at) < new Date()) return json({ error: "This code has expired. Sign in again to get a new one." }, 401);
      if (row.attempts >= 5) { await admin.from("login_codes").delete().eq("ticket", row.ticket); return json({ error: "Too many wrong codes. Sign in again to get a new one." }, 429); }
      if ((await sha(`${String(body.code ?? "").trim()}:${row.ticket}`)) !== row.code_hash) {
        await admin.from("login_codes").update({ attempts: row.attempts + 1 }).eq("ticket", row.ticket);
        return json({ error: `Wrong code. ${4 - row.attempts} tr${4 - row.attempts === 1 ? "y" : "ies"} left.` }, 401);
      }
      await admin.from("login_codes").delete().eq("ticket", row.ticket);
      await markVerified(row.access_token, row.user_id, true);
      return json({ access_token: row.access_token, refresh_token: row.refresh_token });
    }

    // ---- Step 1: username/email + password ----
    const { login, password } = body;
    const hqSignIn = body.place !== "pos";
    const raw = String(login ?? "").trim().toLowerCase();
    if (!raw || !password) return json({ error: "Enter your username or email and password." }, 400);
    if (/\s/.test(raw)) return json({ error: "Usernames and emails can't have spaces." }, 400);

    const isEmail = raw.includes("@");
    const cols = "id,username,active,role,on_shift,email";
    const { data: staff } = isEmail
      ? await admin.from("staff").select(cols).eq("email", raw).maybeSingle()
      : await admin.from("staff").select(cols).eq("username", keyOf(raw)).maybeSingle();
    // Lock per account AND network, so someone elsewhere can't lock a staff member out of the shop.
    const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
    const lockKey = `${staff?.id ?? (isEmail ? raw : keyOf(raw))}|${ip}`;

    const { data: attempt } = await admin.from("login_attempts").select("*").eq("login", lockKey).maybeSingle();
    if (attempt?.locked_until && new Date(attempt.locked_until) > new Date()) {
      const mins = Math.ceil((new Date(attempt.locked_until).getTime() - Date.now()) / 60000);
      return json({ error: `Too many wrong tries. Try again in ${mins} minute${mins === 1 ? "" : "s"}, or ask the owner to reset your password.` }, 429);
    }
    if (staff?.active && staff.role === "cashier" && !staff.on_shift) {
      return json({ error: "Your shift hasn't been opened. Ask your manager to switch you on in HQ → Staff." }, 403);
    }

    let session = null;
    if (staff?.active) {
      const { data: u } = await admin.auth.admin.getUserById(staff.id);
      if (u.user?.email) session = (await anonClient().auth.signInWithPassword({ email: u.user.email, password })).data.session;
    } else if (!staff) {
      // Same amount of work for unknown accounts, so timing doesn't reveal which usernames exist.
      const email = isEmail ? raw : `${keyOf(raw) || "x"}@staff.toyestech.app`;
      session = (await anonClient().auth.signInWithPassword({ email, password })).data.session;
    }
    if (!session || !staff) {
      const locked = await failAttempt(lockKey, attempt);
      return json({ error: locked ? `Too many wrong tries. Try again in ${LOCK_MINUTES} minutes.` : WRONG }, 401);
    }
    if (attempt) await admin.from("login_attempts").delete().eq("login", lockKey);

    // Managers and the owner signing in to HQ: email a code (when email works and they have an address).
    const { data: required } = await admin.rpc("require_two_step");
    const wantsCode = hqSignIn && staff.role !== "cashier" && required !== false && !!staff.email && !!RESEND;
    if (wantsCode) {
      const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, "0");
      const ticket = crypto.randomUUID();
      try {
        await sendCode(staff.email!, code);
      } catch {
        // Email is down: don't lock people out of their own shop. Let them in with the password.
        await markVerified(session.access_token, staff.id, true);
        return json({ access_token: session.access_token, refresh_token: session.refresh_token, note: "email_unavailable" });
      }
      await admin.from("login_codes").insert({
        ticket, user_id: staff.id, code_hash: await sha(`${code}:${ticket}`),
        access_token: session.access_token, refresh_token: session.refresh_token,
        expires_at: new Date(Date.now() + CODE_MINUTES * 60000).toISOString(),
      });
      return json({ needs_code: true, ticket, sent_to: maskEmail(staff.email!) });
    }

    await markVerified(session.access_token, staff.id, hqSignIn || staff.role === "cashier");
    return json({ access_token: session.access_token, refresh_token: session.refresh_token });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Unexpected error" }, 500);
  }
});
