import { supabase } from "@/lib/supabase";

/** 2-step sign-in with an authenticator app (Google Authenticator, Microsoft Authenticator, Authy…). */

/** "code" = signed in with password but the 6-digit code is still needed; "ok" = fully verified or no 2-step set up. */
export const twoStepState = async (): Promise<"ok" | "code"> => {
  const { data } = await supabase!.auth.mfa.getAuthenticatorAssuranceLevel();
  return data && data.nextLevel === "aal2" && data.currentLevel !== "aal2" ? "code" : "ok";
};

export const verifiedFactor = async () => {
  const { data } = await supabase!.auth.mfa.listFactors();
  return data?.totp.find((f) => f.status === "verified") ?? null;
};

/** Check the 6-digit code for sign-in. */
export const verifyCode = async (code: string) => {
  const f = await verifiedFactor();
  if (!f) throw new Error("2-step isn't set up on this account.");
  const { error } = await supabase!.auth.mfa.challengeAndVerify({ factorId: f.id, code });
  if (error) throw new Error(/invalid|expired/i.test(error.message) ? "That code is wrong or expired. Check the app and try again." : error.message);
};

/** Start setting up: returns a QR code to scan and the secret to type in by hand. */
export const startSetup = async () => {
  const { data: list } = await supabase!.auth.mfa.listFactors();
  for (const f of list?.all ?? []) if (f.status !== "verified") await supabase!.auth.mfa.unenroll({ factorId: f.id });
  const { data, error } = await supabase!.auth.mfa.enroll({ factorType: "totp", friendlyName: `Toyes Tech ${new Date().toISOString().slice(0, 16)}` });
  if (error) throw new Error(error.message);
  return { factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret };
};

export const finishSetup = async (factorId: string, code: string) => {
  const { error } = await supabase!.auth.mfa.challengeAndVerify({ factorId, code });
  if (error) throw new Error(/invalid|expired/i.test(error.message) ? "That code is wrong or expired. Use the newest code in the app." : error.message);
};

export const removeTwoStep = async () => {
  const f = await verifiedFactor();
  if (f) {
    const { error } = await supabase!.auth.mfa.unenroll({ factorId: f.id });
    if (error) throw new Error(error.message);
  }
};

export const requiresTwoStep = async () => {
  const { data, error } = await supabase!.rpc("require_two_step");
  if (error) return false; // policy not installed yet on this database: don't force setup
  return data !== false;
};
