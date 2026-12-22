import { Link } from "react-router-dom";
import Page from "@/components/web/Page";
import { Card } from "@/components/web/parts";
import { useWishlist } from "@/context/WishlistContext";

const Wishlist = () => {
  const { wishlistItems } = useWishlist();
  return (
    <Page title="Saved items | Toyes Tech">
      {wishlistItems.length ? (
        <><div className="s-tl"><h1>Saved items</h1></div><div className="s-grid">{wishlistItems.map((p) => <Card key={p.id} p={p} />)}</div></>
      ) : (
        <div className="s-empty"><h1>Nothing saved yet</h1><p className="s-k">Press Save on any product to keep it here.</p><Link to="/shop" className="s-btn">Start shopping</Link></div>
      )}
    </Page>
  );
};

export default Wishlist;
