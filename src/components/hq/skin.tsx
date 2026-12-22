import type { ComponentType, ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Blocks, Empty, Seg, Status, Top } from "./ui";

/** The old kit's parts drawn in the HQ look, for pages the design doesn't cover (products, stores, alerts, security). */
export const PageHeader = ({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) => <div className="pb-1"><Top title={title} sub={subtitle}>{actions && <div className="flex w-full flex-wrap gap-2 min-[900px]:w-auto">{actions}</div>}</Top></div>;
export const Panel = ({ title, action, children, className, padded = true }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; padded?: boolean }) => (
  <section className={cn("overflow-hidden rounded-[18px] bg-white", className)}>
    {(title || action) && <header className="flex min-h-[56px] items-center justify-between gap-3 px-5 pt-2 min-[900px]:px-7"><h2>{title}</h2>{action}</header>}
    <div className={padded ? "p-5 min-[900px]:px-7" : ""}>{children}</div>
  </section>
);
type Tone = "neutral" | "good" | "warn" | "bad" | "info" | "accent";
export const Pill = ({ tone = "neutral", children }: { tone?: Tone; children: ReactNode; dot?: boolean }) =>
  tone === "good" || tone === "warn" || tone === "bad" ? <span className="text-sm"><Status kind={({ good: "good", warn: "low", bad: "out" } as const)[tone]}>{children}</Status></span> : <span className="inline-block whitespace-nowrap rounded-lg bg-[#F5F4F1] px-2 py-0.5 text-[13px] text-[#66635E]">{children}</span>;
export const Segmented = <T extends string>(p: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode }[] }) => <Seg label="Show" {...p} />;
export const EmptyState = ({ title, children, action }: { icon?: ComponentType<{ className?: string }>; title: string; children?: ReactNode; action?: ReactNode }) => <div className="px-5 min-[900px]:px-7"><Empty title={title}>{children}</Empty>{action && <div className="-mt-4 pb-8">{action}</div>}</div>;
export const SkeletonRows = ({ rows = 5 }: { rows?: number }) => <div className="px-5 min-[900px]:px-7"><Blocks rows={rows} /></div>;
export const btn = {
  primary: "q-btn go", dark: "q-btn go", secondary: "q-btn",
  ghost: "inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl px-3 text-[#66635E] transition hover:text-[#111114]",
  danger: "inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl px-3 font-medium text-[#C40F0F] transition hover:bg-[#F5F4F1]",
};
export const field = "h-[50px] w-full rounded-xl border border-[#CFCBC4] bg-white px-3.5 text-base text-[#111114] placeholder:text-[#77736D]";
export const label = "block text-sm font-normal text-[#66635E]";
export const table = { wrap: "overflow-x-auto px-5 min-[900px]:px-7", table: "q-tb", thead: "", th: "pr-4", tr: "", td: "", num: "n" };
