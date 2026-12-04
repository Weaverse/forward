import { handleShopifyCartRequest } from "@/lib/cart/shopify-cart";

const handleCart = (request: Request) => handleShopifyCartRequest(request);

export { handleCart as GET, handleCart as POST };
