/**
 * The cart bar's summary. The header count is in PIECES, so "10 items" for one
 * product × 10 pcs read wrong; say both when the product count is known.
 *   cartSummaryLabel(10, 1)    -> "1 product · 10 pcs"
 *   cartSummaryLabel(25, 3)    -> "3 products · 25 pcs"
 *   cartSummaryLabel(10, null) -> "10 pcs in cart"   (product count not loaded yet)
 */
export function cartSummaryLabel(pieces: number, products: number | null): string {
  const pcs = `${pieces} ${pieces === 1 ? "pc" : "pcs"}`;
  if (products === null || products <= 0) return `${pcs} in cart`;
  return `${products} ${products === 1 ? "product" : "products"} · ${pcs}`;
}
