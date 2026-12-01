import { supabase } from "@/lib/supabase";

/** Owner's rule: do managers and the owner need an emailed code to sign in to HQ? (default yes) */
export const requiresTwoStep = async () => {
  const { data, error } = await supabase!.rpc("require_two_step");
  if (error) return false;
  return data !== false;
};

/**
 * Did this session come through the HQ sign-in (with the code when needed)? A session from the POS sign-in
 * or one made before this check existed answers no: HQ then asks the person to sign in to HQ again.
 * If the check isn't installed on the database yet, it answers yes so nobody is locked out.
 */
export const hqSessionOk = async () => {
  const { data, error } = await supabase!.rpc("two_step_ok");
  if (error) return true;
  return data === true;
};
