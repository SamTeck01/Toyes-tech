import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import Page from "@/components/web/Page";
import { days } from "@/components/web/parts";
import { DELIVERY_ZONES, FREE_DELIVERY_THRESHOLD } from "@/config/store";
import { formatPrice } from "@/lib/format";

const Terms = () => {
  const { hash } = useLocation();
  useEffect(() => { if (hash) document.getElementById(hash.slice(1))?.scrollIntoView({ behavior: "instant" as ScrollBehavior }); }, [hash]);
  return (
    <Page title="Terms, delivery and returns | Toyes Tech">
      <div className="s-tl"><h1>Terms, delivery and returns</h1></div>
      <div className="s-text">
        <p>By using this website, you agree to these terms.</p>
        <h2>What you buy</h2>
        <p>We check every gadget we sell. New items carry the manufacturer's warranty. UK-used and used items carry a limited 6-month Toyes Tech warranty.</p>
        <h2 id="delivery">Delivery</h2>
        <p>We deliver to every state in Nigeria. Delivery is free from {formatPrice(FREE_DELIVERY_THRESHOLD)}.</p>
        <div style={{ maxWidth: 560, marginTop: 14 }}>
          {([["local", "Ilorin and the rest of Kwara"], ["near", "Oyo, Osun, Ekiti, Kogi, Niger"], ["far", "Every other state"]] as const).map(([z, name]) => (
            <div key={z} className="s-kv item"><span>{name}<small>{days(DELIVERY_ZONES[z].eta)}</small></span><span>{formatPrice(DELIVERY_ZONES[z].fee)}</span></div>
          ))}
        </div>
        <h2 id="returns">Returns</h2>
        <p>You have 7 days from delivery to return an item that isn't right. Contact us with your order number and we'll arrange a replacement or refund.</p>
      </div>
    </Page>
  );
};

export default Terms;
