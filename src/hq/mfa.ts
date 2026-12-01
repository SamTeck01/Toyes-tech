import { supabase } from "@/lib/supabase";

/** Owner's rule: do managers and the owner need an emailed code to sign in to HQ? (off until email sending is set up) */
export const requiresTwoStep = async () => {
  const { data, error } = await supabase!.rpc("require_two_step");
  if (error) return false;
  return data === true;
};
