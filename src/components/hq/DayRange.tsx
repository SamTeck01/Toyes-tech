import { useState } from "react";
import { ymd } from "@/hq/data";
import { FIRST_DAY, tidyDays, type Days } from "@/lib/days";
import { cn } from "@/lib/utils";
import { Field } from "@/components/hq/ui";

/** From one day to another. `row`: on a laptop the button sits beside the dates. Nothing loads until Show is tapped, so a half-typed date never does. */
const DayRange = ({ value, onShow, row }: { value: Days; onShow: (d: Days) => void; row?: boolean }) => {
  const [from, setFrom] = useState(value.from);
  const [to, setTo] = useState(value.to);
  const today = ymd(new Date());
  const days = tidyDays(from, to, today);
  return (
    <form className={cn("mt-2", row && "min-[900px]:flex min-[900px]:max-w-[640px] min-[900px]:items-end min-[900px]:gap-2")} onSubmit={(e) => { e.preventDefault(); if (days) { setFrom(days.from); setTo(days.to); onShow(days); } }}>
      <div className="flex flex-1 gap-2">
        <Field label="From" type="date" className="min-w-0 flex-1" min={FIRST_DAY} max={today} value={from} onChange={(e) => setFrom(e.target.value)} />
        <Field label="To" type="date" className="min-w-0 flex-1" min={FIRST_DAY} max={today} value={to} onChange={(e) => setTo(e.target.value)} />
      </div>
      <button className={cn("q-btn go w mt-2", row && "min-[900px]:mt-0 min-[900px]:h-[50px] min-[900px]:!w-auto")} disabled={!days}>Show these days</button>
    </form>
  );
};

export default DayRange;
