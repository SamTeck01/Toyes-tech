import { useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import PasswordInput from "@/components/PasswordInput";
import OrderRow from "@/components/web/OrderRow";
import Page from "@/components/web/Page";
import { NIGERIAN_STATES } from "@/config/store";
import { useAuth } from "@/context/AuthContext";
import { useOrders } from "@/context/OrderContext";
import { useWishlist } from "@/context/WishlistContext";

const AuthForms = () => {
  const { signIn, register } = useAuth();
  const [mode, setMode] = useState<"signin" | "register">("signin");
  const [form, setForm] = useState({ name: "", email: "", password: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      if (mode === "signin") await signIn(form.email, form.password);
      else await register(form.name, form.email, form.password);
      toast.success(mode === "signin" ? "Welcome back!" : "Account created. Welcome to Toyes Tech!");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="s-form">
      <div className="s-tl"><h1>{mode === "signin" ? "Sign in" : "Create an account"}</h1><p className="s-k">See your orders and check out faster.</p></div>
      <div className="s-seg">
        {(["signin", "register"] as const).map((m) => (
          <button key={m} type="button" aria-pressed={mode === m} onClick={() => { setMode(m); setError(""); }}>{m === "signin" ? "Sign in" : "New here"}</button>
        ))}
      </div>
      <form onSubmit={submit}>
        {mode === "register" && <label className="s-f">Full name<input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoComplete="name" /></label>}
        <label className="s-f">Email<input required type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} autoComplete="email" /></label>
        <label className="s-f">Password<PasswordInput required minLength={6} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} autoComplete={mode === "signin" ? "current-password" : "new-password"} /></label>
        {error && <span className="s-er" role="alert">{error}</span>}
        <button disabled={busy} className="s-btn full" style={{ background: busy ? undefined : "var(--s-ink)", color: busy ? undefined : "#fff" }}>{busy ? "One moment…" : mode === "signin" ? "Sign in" : "Create account"}</button>
      </form>
    </div>
  );
};

const Dashboard = () => {
  const { user, updateProfile, signOut } = useAuth();
  const { orders } = useOrders();
  const { wishlistItems } = useWishlist();
  const [profile, setProfile] = useState({
    name: user!.name, phone: user!.phone ?? "", address: user!.address ?? "", city: user!.city ?? "", state: user!.state ?? "",
  });
  const myOrders = orders.filter((o) => o.customer.email.toLowerCase() === user!.email);

  return (
    <>
      <div className="s-hd s-tl"><h1>Hello, {user!.name.split(" ")[0]}</h1><button type="button" className="s-lk" onClick={() => { signOut(); toast("Signed out"); }}>Sign out</button></div>
      <div className="s-two">
        <section>
          <div className="s-hd"><h2 className="s-h3" style={{ padding: 0 }}>Your orders</h2>{myOrders.length > 0 && <Link to="/orders" className="s-lk">See all</Link>}</div>
          {myOrders.length ? myOrders.slice(0, 5).map((o) => <OrderRow key={o.id} o={o} />) : <p className="s-k">You haven't ordered anything yet. <Link to="/shop" className="underline underline-offset-4">Start shopping</Link></p>}
          <Link to="/wishlist" className="s-kv item" style={{ marginTop: 18 }}><span>Saved items</span><span>{wishlistItems.length}</span></Link>
        </section>
        <form className="s-box" onSubmit={(e) => { e.preventDefault(); updateProfile(profile); toast("Details saved"); }}>
          <h2 className="s-h3">Delivery details</h2>
          <p className="s-k s-sm">We fill these in for you at checkout.</p>
          <div className="s-ff">
            {([["name", "Full name", "name"], ["phone", "Phone number", "tel"], ["address", "Street address", "street-address"], ["city", "City or town", "address-level2"]] as const).map(([k, label, ac]) => (
              <label key={k} className={`s-f ${k === "address" ? "full" : ""}`}>{label}<input autoComplete={ac} value={profile[k]} onChange={(e) => setProfile({ ...profile, [k]: e.target.value })} /></label>
            ))}
            <label className="s-f">State<select value={profile.state} onChange={(e) => setProfile({ ...profile, state: e.target.value })}>
              <option value="">Choose a state</option>{[...new Set([profile.state, ...NIGERIAN_STATES])].filter(Boolean).map((s) => <option key={s}>{s}</option>)}
            </select></label>
          </div>
          <button className="s-btn wh full" style={{ marginTop: 18 }}>Save details</button>
        </form>
      </div>
    </>
  );
};

const Account = () => {
  const { user } = useAuth();
  return <Page title="Your account | Toyes Tech">{user ? <Dashboard /> : <AuthForms />}</Page>;
};

export default Account;
