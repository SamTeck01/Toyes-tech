/**
 * A photo of the actual product, uploaded by the shop. Older products carry a stock picture shared by
 * every item of that type (one charger photo on 180 chargers), which misleads a cashier, so it isn't shown.
 */
export const realPhoto = (image: string | null | undefined) => (image?.includes("/storage/v1/object/public/product-images/") ? image : null);
