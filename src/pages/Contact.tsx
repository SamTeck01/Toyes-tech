import { useState } from "react";
import Page from "@/components/web/Page";
import { Ic } from "@/components/web/parts";
import { PICKUP_LOCATIONS, STORE, whatsappLink } from "@/config/store";

const TOPICS = ["A product", "An order", "A return", "Business", "Something else"];

const Contact = () => {
  const [form, setForm] = useState({ name: "", topic: TOPICS[0], message: "" });
  const [tried, setTried] = useState(false);
  const bad = { name: tried && !form.name.trim(), message: tried && !form.message.trim() };

  // There is no inbox behind this form, so it opens WhatsApp with the message ready to send.
  const send = (e: React.FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (!form.name.trim() || !form.message.trim()) return;
    window.open(whatsappLink(`Hi Toyes Tech, I'm ${form.name.trim()}. It's about: ${form.topic}.\n\n${form.message.trim()}`), "_blank", "noopener");
  };

  return (
    <Page title="Help and stores | Toyes Tech">
      <div className="s-tl"><h1>Help and stores</h1></div>
      <div className="s-two">
        <form onSubmit={send} noValidate className="s-main-form">
          <h2 className="s-h3">Send us a message</h2>
          <label className="s-f">Your name<input className={bad.name ? "bad" : ""} value={form.name} autoComplete="name" onChange={(e) => setForm({ ...form, name: e.target.value })} />{bad.name && <span className="s-er" role="alert">Type your name.</span>}</label>
          <label className="s-f">What is it about?<select value={form.topic} onChange={(e) => setForm({ ...form, topic: e.target.value })}>{TOPICS.map((t) => <option key={t}>{t}</option>)}</select></label>
          <label className="s-f">Message<textarea className={bad.message ? "bad" : ""} value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} />{bad.message && <span className="s-er" role="alert">Type your message.</span>}</label>
          <button className="s-btn full" style={{ marginTop: 18 }}><Ic n="chat" />Send on WhatsApp</button>
        </form>
        <div className="s-box">
          {PICKUP_LOCATIONS.map((l) => <div key={l.id} className="s-kv item"><span><b>{l.name}</b><small>{l.address}</small><small>{l.hours}</small></span></div>)}
          <div className="s-kv item"><span><b>Lagos</b><small>Lekki Phase 1, Victoria Island</small><small>Mon to Fri, 9am to 6pm. Saturday, 10am to 3pm. Sunday, online only</small></span></div>
          <div className="s-kv item"><span><b>Call us</b>{STORE.phoneDisplay.split(", ").map((n) => <a key={n} href={`tel:${n.replace(/\s/g, "")}`} className="s-lk" style={{ display: "flex" }}>{n}</a>)}</span></div>
          <div className="s-kv item"><span><b>Email</b><a href={`mailto:${STORE.email}`} className="s-lk" style={{ display: "flex" }}>{STORE.email}</a></span></div>
        </div>
      </div>
    </Page>
  );
};

export default Contact;
