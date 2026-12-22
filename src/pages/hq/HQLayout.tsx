import { useEffect, useState } from "react";
import { Link, Navigate, Outlet, useLocation } from "react-router-dom";
import * as Dialog from "@radix-ui/react-dialog";
import { useHQ } from "@/hq/HQContext";
import { LogoMark } from "@/components/Logo";
import { cn } from "@/lib/utils";
import ErrorBoundary from "@/components/ErrorBoundary";
import PageLoading from "@/components/PageLoading";
import ClockCheck from "@/components/ClockCheck";
import { ArrowUpRight, CreditCard, LayoutDashboard, LogOut, Mail, MapPin, Menu, Package, Receipt, ShieldCheck, ShoppingBag, Tag, TrendingUp, UserCard, Users, X, type LucideIcon } from "@/components/icons";

type Item = { to: string; label: string; icon: LucideIcon };

const HQLayout = () => {
  const { loading, me, isOwner, signOut, stores } = useHQ();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  useEffect(() => { setOpen(false); window.scrollTo(0, 0); }, [pathname]);
  if (loading) return <PageLoading />;
  if (!me) return <Navigate to="/admin/login" replace />;

  const isOn = (to: string) => (to === "/admin" ? pathname === to : pathname.startsWith(to));
  const myStore = stores.find((s) => s.id === me.store_id)?.name;
  const groups: { label: string; items: Item[] }[] = [
    { label: "Business", items: [
      { to: "/admin", label: "Overview", icon: LayoutDashboard },
      { to: "/admin/sales", label: "Sales", icon: Receipt },
      { to: "/admin/reports", label: "Reports", icon: TrendingUp },
      { to: "/admin/inventory", label: "Inventory", icon: Package },
      { to: "/admin/products", label: "Products", icon: Tag },
      { to: "/admin/customers", label: "Customers", icon: UserCard },
    ] },
    { label: "Team and setup", items: [
      { to: "/admin/staff", label: "Staff", icon: Users },
      { to: "/admin/security", label: "Security", icon: ShieldCheck },
      ...(isOwner ? [
        { to: "/admin/stores", label: "Stores", icon: MapPin },
        { to: "/admin/alerts", label: "Email alerts", icon: Mail },
        { to: "/admin/orders", label: "Website orders", icon: ShoppingBag },
      ] : []),
    ] },
  ];
  const tabs: Item[] = [
    { to: "/admin", label: "Home", icon: LayoutDashboard },
    { to: "/admin/sales", label: "Sales", icon: Receipt },
    { to: "/admin/reports", label: "Reports", icon: TrendingUp },
    { to: "/admin/inventory", label: "Stock", icon: Package },
  ];
  const brand = <Link to="/admin" className="q-brand"><LogoMark className="h-8 w-8" /><span>Toyes<span className="text-[#C40F0F]">Tech</span></span></Link>;

  const side = (
    <>
      <nav aria-label="Main" className="q-nav">
        {groups.map((g) => (
          <div key={g.label}>
            <p>{g.label}</p>
            {g.items.map((i) => <Link key={i.to} to={i.to} aria-current={isOn(i.to) ? "page" : undefined} className={cn("q-item", isOn(i.to) && "on")}><i.icon />{i.label}</Link>)}
          </div>
        ))}
      </nav>
      <Link to="/pos" className="q-pos"><CreditCard />Open POS<ArrowUpRight className="ml-auto" /></Link>
      <div className="q-me">
        <span aria-hidden="true">{me.full_name[0]}</span>
        <div><b>{me.full_name}</b><small>{isOwner ? "Owner" : `Manager, ${myStore ?? "store"}`}</small></div>
        <button onClick={() => void signOut()} aria-label="Sign out" title="Sign out"><LogOut /></button>
      </div>
    </>
  );

  return (
    <div className="q-shell">
      <aside className="q-side">{brand}{side}</aside>
      <header className="q-phead">{brand}<Link to="/pos" className="q-pos"><CreditCard />Open POS</Link></header>
      <main className="q-main">
        <div className="q-in q-warnbar"><ClockCheck /></div>
        <div key={pathname} className="q-in q-enter"><ErrorBoundary where="hq"><Outlet /></ErrorBoundary></div>
      </main>
      <nav className="q-tabs" aria-label="Quick links">
        {tabs.map((n) => <Link key={n.to} to={n.to} aria-current={isOn(n.to) ? "page" : undefined} className={isOn(n.to) ? "on" : ""}><n.icon />{n.label}</Link>)}
        <button onClick={() => setOpen(true)} className={tabs.some((t) => isOn(t.to)) ? "" : "on"}><Menu />More</button>
      </nav>

      {/* Phones: the same sidebar, opened from More. */}
      <Dialog.Root open={open} onOpenChange={setOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-black/45" />
          <Dialog.Content className="q-side q-shell draw" aria-describedby={undefined}>
            <Dialog.Title className="sr-only">Menu</Dialog.Title>
            <div className="flex items-start justify-between">{brand}<Dialog.Close className="q-close" aria-label="Close menu"><X /></Dialog.Close></div>
            {side}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
};

export default HQLayout;
