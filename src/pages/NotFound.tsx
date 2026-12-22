import { Link } from "react-router-dom";
import Page from "@/components/web/Page";

const NotFound = () => (
  <Page title="Page not found | Toyes Tech">
    <div className="s-empty"><h1>That page isn't here</h1><p className="s-k">The link may be old or mistyped.</p><Link to="/" className="s-btn">Go to the shop</Link></div>
  </Page>
);

export default NotFound;
