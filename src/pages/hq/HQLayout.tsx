import { useEffect, useState } from "react";
import { Link, Navigate, Outlet, useLocation } from "react-router-dom";
import { useHQ } from "@/hq/HQContext";
import { LogoMark } from "@/components/Logo";
import { cn } from "@/lib/utils";
import ErrorBoundary from "@/components/ErrorBoundary";
import PageLoading from "@/components/PageLoading";
import ClockCheck from "@/components/ClockCheck";
import { Ic, Panel, Row, type QIcon } from "@/components/hq/ui";

const NAV: { to: string; label: QIcon; also?: string }[] = [
  { to: "/admin", label: "Home" },
  { to: "/admin/sales", label: "Sales" },
  { to: "/admin/reports", label: "Reports" },
  { to: "/admin/inventory", label: "Stock", also: "/admin/products" },
  { to: "/admin/customers", label: "Customers" },
  { to: "/admin/staff", label: "Staff" },
];

const HQLayout = () => {
  const { loading, me, isOwner, signOut, stores } = useHQ();
  const { pathname } = useLocation();
  const [open, setOpen] = useState<"more" | "settings" | null>(null);
  useEffect(() => { setOpen(null); window.scrollTo(0, 0); }, [pathname]);
  if (loading) return <PageLoading />;
  if (!me) return <Navigate to="/admin/login" replace />;

  const isOn = (n: (typeof NAV)[number]) => (n.to === "/admin" ? pathname === n.to : pathname.startsWith(n.to) || (!!n.also && pathname.startsWith(n.also)));
  const here = NAV.find(isOn)?.label;
  const myStore = stores.find((s) => s.id === me.store_id)?.name;

  return (
    <div className="q-shell">
      <aside className="q-side">
        <Link to="/admin" className="q-brand"><LogoMark className="h-[30px] w-[30px]" /><span>Toyes<span className="text-[#C40F0F]">Tech</span></span></Link>
        <nav aria-label="Main">
          {NAV.map((n) => <Link key={n.to} to={n.to} aria-current={here === n.label ? "page" : undefined} className={cn("q-item", here === n.label && "on")}><Ic n={n.label} />{n.label}</Link>)}
        </nav>
        <button onClick={() => setOpen("settings")} className={cn("q-item mt-auto", !here && "on")}><Ic n="More" />Settings</button>
        <Link to="/pos" className="q-item"><Ic n="pos" />Open the POS</Link>
      </aside>
      <main className="q-main">
        <div className="q-in q-warnbar"><ClockCheck /></div>
        <div key={pathname} className="q-in q-enter"><ErrorBoundary where="hq"><Outlet /></ErrorBoundary></div>
      </main>
      <nav className="q-tabs" aria-label="Main">
        {NAV.slice(0, 4).map((n) => <Link key={n.to} to={n.to} aria-current={here === n.label ? "page" : undefined} className={here === n.label ? "on" : ""}><Ic n={n.label} />{n.label}</Link>)}
        <button onClick={() => setOpen("more")} className={!here || here === "Customers" || here === "Staff" ? "on" : ""}><Ic n="More" />More</button>
      </nav>

      <Panel open={!!open} onClose={() => setOpen(null)} title={open === "more" ? "More" : "Settings"}>
        <ul className="q-rows">
          {open === "more" && (
            <>
              <Row a="Customers" b="Bulk orders and who owes" to="/admin/customers" />
              <Row a="Staff" b="Their sales and shifts" to="/admin/staff" />
              <Row a="Busy times" b="When to keep everyone in" to="/admin/reports/busy" />
              <Row a="Day by day" b="Every day this week" to="/admin/reports/days" />
              <Row a="Open the POS" b="Sell from this phone" to="/pos" />
            </>
          )}
          <Row a="Products and photos" b="Add, edit, import" to="/admin/products" />
          {isOwner && <Row a="Stores" b="Names, addresses, codes" to="/admin/stores" />}
          {isOwner && <Row a="Email alerts" b="Sales, refunds, low stock" to="/admin/alerts" />}
          {isOwner && <Row a="Website orders" b="Orders from the shop website" to="/admin/orders" />}
          <Row a="Security" b="Sign-in codes and devices" to="/admin/security" />
        </ul>
        <div className="q-kv mt-2 items-center"><span><b className="text-[#111114]">{me.full_name}</b><small>{isOwner ? "Owner, all stores" : `Manager, ${myStore ?? "store"}`}</small></span><button onClick={() => void signOut()} className="q-btn q">Sign out</button></div>
      </Panel>
    </div>
  );
};

export default HQLayout;
