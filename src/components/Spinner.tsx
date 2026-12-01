import { cn } from "@/lib/utils";

/** Small spinning ring for buttons and inline "loading…" text. */
const Spinner = ({ light, className }: { light?: boolean; className?: string }) => (
  <span role="status" aria-label="Loading" className={cn("inline-block h-4 w-4 animate-spin rounded-full border-2", light ? "border-white/40 border-t-white" : "border-ink/20 border-t-ink/70", className)} />
);

export default Spinner;
