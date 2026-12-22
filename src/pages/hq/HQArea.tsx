import { useEffect, useLayoutEffect } from "react";
import "./hq.css";
import Security from "./Security";
import { Navigate, Route, Routes } from "react-router-dom";
import { HQProvider, useHQ } from "@/hq/HQContext";
import HQLogin from "./HQLogin";
import HQLayout from "./HQLayout";
import Overview from "./Overview";
import HQSales from "./HQSales";
import Reports from "./Reports";
import Customers from "./Customers";
import StaffProfile from "./StaffProfile";
import Inventory from "./Inventory";
import StockArrived from "./StockArrived";
import Products from "./Products";
import Staff from "./Staff";
import Stores from "./Stores";
import Alerts from "./Alerts";

/** Lets the owner open the older website order/review tools, which check this flag. */
const WebsiteToolsAccess = () => {
  const { isOwner } = useHQ();
  useEffect(() => {
    if (isOwner) localStorage.setItem("toyes_admin_session", "active");
  }, [isOwner]);
  return null;
};

const OwnerOnly = ({ children }: { children: JSX.Element }) => {
  const { isOwner } = useHQ();
  return isOwner ? children : <Navigate to="/admin" replace />;
};

/** Turns the HQ look on for as long as HQ is open; the POS and the shop never get it. */
const useHQLook = () =>
  useLayoutEffect(() => {
    document.body.classList.add("hq");
    window.dispatchEvent(new Event("toyes-look"));
    return () => { document.body.classList.remove("hq"); window.dispatchEvent(new Event("toyes-look")); };
  }, []);

/** Installed from HQ, the app opens HQ. Everywhere else it stays the POS app. */
const useHQApp = () =>
  useEffect(() => {
    const link = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    if (!link) return;
    const pos = link.href;
    link.href = "/admin.webmanifest";
    return () => { link.href = pos; };
  }, []);

const HQArea = () => {
  useHQLook();
  useHQApp();
  return (
  <HQProvider>
    <WebsiteToolsAccess />
    <Routes>
      <Route path="login" element={<HQLogin />} />
      <Route path="dashboard" element={<Navigate to="/admin" replace />} />
      <Route path="pos" element={<Navigate to="/pos" replace />} />
      <Route element={<HQLayout />}>
        <Route index element={<Overview />} />
        <Route path="sales" element={<HQSales />} />
        <Route path="reports" element={<Reports />} />
        <Route path="reports/*" element={<Navigate to="/admin/reports" replace />} />
        <Route path="inventory" element={<Inventory />} />
        <Route path="inventory/arrived" element={<StockArrived />} />
        <Route path="staff" element={<Staff />} />
        <Route path="staff/:id" element={<StaffProfile />} />
        <Route path="customers" element={<Customers />} />
        <Route path="products" element={<Products />} />
        <Route path="security" element={<Security />} />
        <Route path="stores" element={<OwnerOnly><Stores /></OwnerOnly>} />
        <Route path="alerts" element={<OwnerOnly><Alerts /></OwnerOnly>} />
        <Route path="*" element={<Navigate to="/admin" replace />} />
      </Route>
    </Routes>
  </HQProvider>
  );
};

export default HQArea;
