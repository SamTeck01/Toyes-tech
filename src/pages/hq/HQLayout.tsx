import { useEffect, useState } from "react";
import { Link, NavLink, Navigate, Outlet } from "react-router-dom";
import { LayoutDashboard, TrendingUp, Package, Tag, Users, MapPin, Mail, LogOut, Menu, X, CreditCard, ShoppingBag, ArrowUpRight, ShieldCheck } from "@/components/icons";
import { useHQ } from "@/hq/HQContext";
import { LogoMark } from "@/components/Logo";
import { cn } from "@/lib/utils";
import { hqSessionOk } from "@/hq/mfa";
import Spinner from "@/components/Spinner";
import ErrorBoundary from "@/components/ErrorBoundary";
import NetBanner from "@/components/NetBanner";

const IDLE_MINUTES = 30;

const HQLayout = () => {
  const { loading, me, isOwner, signOut, stores } = useHQ();
  const [open, setOpen] = useState(false);
  // HQ needs a session from the HQ sign-in (password + emailed code when needed). A POS session asks again.
  const [gate, setGate] = useState<"checking" | "again" | "ok">("checking");
  useEffect(() => {
    if (!me) return;
    hqSessionOk().then((ok) => setGate(ok ? "ok" : "again")).catch(() => setGate("ok"));
  }, [me?.id]);

  // Sign out after 30 minutes without any activity, so an open laptop doesn't stay signed in.
  useEffect(() => {
    if (!me) return;
    let last = Date.now();
    const bump = () => { last = Date.now(); };
    const evs = ["pointerdown", "keydown", "scroll", "touchstart"];
    evs.forEach((e) => window.addEventListener(e, bump, { passive: true }));
    const t = setInterval(() => { if (Date.now() - last > IDLE_MINUTES * 60_000) void signOut(); }, 30_000);
    return () => { evs.forEach((e) => window.removeEventListener(e, bump)); clearInterval(t); };
  }, [me, signOut]);

  if (loading) return <div className="min-h-screen bg-stone-100" />;
  if (!me) return <Navigate to="/admin/login" replace />;
  if (gate !== "ok") {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-stone-100 p-4">
        <div className="w-full max-w-md rounded-3xl border border-line bg-white p-6 text-center shadow-[0_16px_40px_-20px_rgba(16,16,20,0.25)] sm:p-8">
          {gate === "checking" ? (
            <p className="flex items-center justify-center gap-2 text-sm text-ink/70"><Spinner /> Opening HQ…</p>
          ) : (
            <>
              <h1 className="font-display text-2xl font-extrabold">Sign in to HQ</h1>
              <p className="mt-2 text-sm text-ink/70">You're signed in on the POS. For safety, HQ needs its own sign-in{" "}(with the code we email you).</p>
              <button onClick={() => void signOut()} className="mt-5 w-full rounded-xl bg-primary py-3.5 font-bold text-white">Continue to sign in</button>
            </>
          )}
        </div>
      </div>
    );
  }


  const groups = [
    {
      label: "Business",
      items: [
        { to: "/admin", label: "Overview", icon: LayoutDashboard, end: true },
        { to: "/admin/sales", label: "Sales", icon: TrendingUp },
        { to: "/admin/inventory", label: "Inventory", icon: Package },
        { to: "/admin/products", label: "Products", icon: Tag },
      ],
    },
    {
      label: "Team & setup",
      items: [
        { to: "/admin/staff", label: "Staff", icon: Users },
        { to: "/admin/security", label: "Security", icon: ShieldCheck },
        ...(isOwner ? [{ to: "/admin/stores", label: "Stores", icon: MapPin }, { to: "/admin/alerts", label: "Email alerts", icon: Mail }] : []),
      ],
    },
  ];
  const myStore = stores.find((s) => s.id === me.store_id)?.name;

  const nav = (
    <div className="flex h-full flex-col">
      <Link to="/admin" className="flex items-center gap-2.5 px-5 pb-6 pt-5">
        <LogoMark className="h-8 w-8" />
        <span className="text-[17px] font-extrabold tracking-tight text-ink">Toyes<span className="text-primary">Tech</span></span>
        <span className="ml-auto rounded-md bg-stone-100 px-1.5 py-0.5 text-[10px] font-semibold text-ink/70">HQ</span>
      </Link>
      <nav className="flex-1 space-y-6 overflow-y-auto px-3">
        {groups.map((g) => (
          <div key={g.label}>
            <p className="px-3 pb-2 text-[11px] font-medium text-ink/70">{g.label}</p>
            <div className="space-y-0.5">
              {g.items.map((i) => (
                <NavLink
                  key={i.to}
                  to={i.to}
                  end={i.end}
                  onClick={() => setOpen(false)}
                  className={({ isActive }) =>
                    cn(
                      "group relative flex items-center gap-3 rounded-lg px-3 py-2 text-[14px] font-medium transition",
                      isActive ? "bg-stone-100 text-ink" : "text-ink/70 hover:bg-stone-50 hover:text-ink",
                    )
                  }
                >
                  {({ isActive }) => (
                    <>
                      {isActive && <span className="absolute inset-y-1.5 left-0 w-[3px] rounded-full bg-primary" />}
                      <i.icon className={cn("h-[18px] w-[18px]", isActive ? "text-primary" : "text-ink/70 group-hover:text-ink/70")} />
                      {i.label}
                    </>
                  )}
                </NavLink>
              ))}
            </div>
          </div>
        ))}
        <div className="space-y-0.5">
          <Link to="/pos" className="flex items-center gap-3 rounded-lg bg-primary px-3 py-2.5 text-[14px] font-semibold text-white transition hover:brightness-110">
            <CreditCard className="h-[18px] w-[18px]" /> Point of Sale (POS) <ArrowUpRight className="ml-auto h-4 w-4 opacity-70" />
          </Link>
          {isOwner && (
            <Link to="/admin/orders" className="flex items-center gap-3 rounded-lg px-3 py-2 text-[14px] font-medium text-ink/70 transition hover:bg-stone-50 hover:text-ink">
              <ShoppingBag className="h-[18px] w-[18px] text-ink/70" /> Website orders
            </Link>
          )}
        </div>
      </nav>
      <div className="m-3 flex items-center gap-3 rounded-xl border border-line bg-stone-50 p-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-primary to-red-700 text-sm font-bold text-white">{me.full_name[0]}</span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-ink">{me.full_name}</p>
          <p className="truncate text-xs text-ink/70">{isOwner ? "Owner · all stores" : `Manager · ${myStore ?? "store"}`}</p>
        </div>
        <button onClick={() => void signOut()} aria-label="Sign out" title="Sign out" className="rounded-lg p-1.5 text-ink/70 transition hover:bg-stone-200 hover:text-ink">
          <LogOut className="h-4 w-4" />
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-stone-100 text-ink">
      <aside className="sticky top-0 hidden h-screen w-[248px] shrink-0 border-r border-line bg-white md:block">{nav}</aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-line bg-white px-4 py-3 md:hidden">
          <button aria-label="Open menu" onClick={() => setOpen(true)} className="text-ink"><Menu className="h-6 w-6" /></button>
          <span className="font-extrabold text-ink">Toyes<span className="text-primary">Tech</span> <span className="text-xs font-semibold text-ink/70">HQ</span></span>
        </header>
        {open && (
          <div className="fixed inset-0 z-50 md:hidden">
            <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setOpen(false)} />
            <div className="absolute inset-y-0 left-0 w-[272px] bg-white">
              <button aria-label="Close menu" onClick={() => setOpen(false)} className="absolute right-3 top-5 text-ink/70"><X className="h-5 w-5" /></button>
              {nav}
            </div>
          </div>
        )}
        <NetBanner />
        <main className="mx-auto w-full max-w-[1280px] flex-1 px-4 pb-28 pt-6 md:px-8 md:py-8"><ErrorBoundary where="hq"><Outlet /></ErrorBoundary></main>
        {/* Phones: the main sections are always one tap away at the bottom, like a banking app. */}
        <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-line bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
          {[
            { to: "/admin", label: "Home", icon: LayoutDashboard, end: true },
            { to: "/admin/sales", label: "Sales", icon: TrendingUp },
            { to: "/admin/inventory", label: "Stock", icon: Package },
            { to: "/admin/products", label: "Products", icon: Tag },
          ].map((t) => (
            <NavLink key={t.to} to={t.to} end={t.end} className={({ isActive }) => cn("flex flex-col items-center gap-1 py-2.5 text-[11px] font-semibold", isActive ? "text-primary" : "text-ink/70")}>
              <t.icon className="h-6 w-6" />{t.label}
            </NavLink>
          ))}
          <button onClick={() => setOpen(true)} className="flex flex-col items-center gap-1 py-2.5 text-[11px] font-semibold text-ink/70"><Menu className="h-6 w-6" />More</button>
        </nav>
      </div>
    </div>
  );
};

export default HQLayout;
