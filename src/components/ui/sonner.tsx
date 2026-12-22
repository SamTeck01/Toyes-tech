import { useEffect, useState } from "react";
import { Toaster as Sonner, toast } from "sonner";

type ToasterProps = React.ComponentProps<typeof Sonner>;

/** Premium toasts: light, rounded, soft shadow, coloured icon, close button. */
const Toaster = ({ ...props }: ToasterProps) => {
  // HQ and the website show a plain ink bar at the bottom (hq.css, web.css); the POS keeps the card at the top.
  const [plain, setPlain] = useState(false);
  useEffect(() => {
    const look = () => setPlain(["hq", "web"].some((c) => document.body.classList.contains(c)));
    look();
    window.addEventListener("toyes-look", look);
    return () => window.removeEventListener("toyes-look", look);
  }, []);
  return (
  <Sonner
    theme="light"
    position={plain ? "bottom-center" : "top-center"}
    richColors={!plain}
    closeButton={!plain}
    duration={plain ? 3000 : 3500}
    className="toaster group"
    toastOptions={{
      classNames: {
        toast: "group toast !rounded-2xl !border !border-line !bg-white !text-ink !shadow-[0_16px_40px_-12px_rgba(16,16,20,0.3)] !px-4 !py-3.5 !text-[15px] !font-semibold !gap-3",
        description: "!text-ink/70 !font-normal",
        actionButton: "!bg-primary !text-white !rounded-lg",
        cancelButton: "!bg-stone-100 !text-ink !rounded-lg",
        closeButton: "!border-line !bg-white",
        success: "[&_[data-icon]]:!text-emerald-600",
        error: "[&_[data-icon]]:!text-red-600",
        warning: "[&_[data-icon]]:!text-amber-600",
      },
    }}
    {...props}
  />
  );
};

export { Toaster, toast };
