import { ymd } from "@/hq/data";

/** A stretch of whole days, first and last day included, as yyyy-mm-dd. */
export type Days = { from: string; to: string };
export const FIRST_DAY = "2020-01-01";

const real = (v: string | null | undefined): v is string => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(new Date(v + "T12:00:00").getTime()) && ymd(new Date(v + "T12:00:00")) === v;

/** Tidy two typed days: the wrong way round is swapped, and days that haven't come yet stop at today. Null if either isn't a real day. */
export const tidyDays = (from: string | null | undefined, to: string | null | undefined, today = ymd(new Date())): Days | null => {
  if (!real(from) || !real(to)) return null;
  const [a, b] = from <= to ? [from, to] : [to, from];
  if (b < FIRST_DAY || a > today) return null;
  return { from: a < FIRST_DAY ? FIRST_DAY : a, to: b > today ? today : b };
};

/** From the start of the first day up to (not including) the start of the day after the last one. */
export const dayBounds = ({ from, to }: Days) => {
  const end = new Date(to + "T00:00:00");
  end.setDate(end.getDate() + 1);
  return { from: new Date(from + "T00:00:00").toISOString(), to: end.toISOString() };
};

/** "3 to 9 December", "28 November to 4 December", with the year when it isn't this one. */
export const daysLabel = ({ from, to }: Days, now = new Date()) => {
  const a = new Date(from + "T12:00:00"), b = new Date(to + "T12:00:00");
  const year = a.getFullYear() !== now.getFullYear() || b.getFullYear() !== now.getFullYear();
  const say = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "long", ...(year ? { year: "numeric" } : {}) });
  if (from === to) return say(b);
  return `${from.slice(0, 7) === to.slice(0, 7) ? a.getDate() : say(a)} to ${say(b)}`;
};
