import Page from "@/components/web/Page";

const Privacy = () => (
  <Page title="Privacy | Toyes Tech">
    <div className="s-tl"><h1>Privacy</h1></div>
    <div className="s-text">
      <p>Your privacy matters at Toyes Tech. This page says how we collect and use your data.</p>
      <h2>What we collect</h2>
      <p>Only what we need to process your orders: your contact details and delivery address.</p>
      <h2>Payment</h2>
      <p>We do not store card details. Paystack handles every payment, encrypted.</p>
    </div>
  </Page>
);

export default Privacy;
