-- Christmas collection only. Historical order lines, stock quantities and register sales are untouched.
CREATE OR REPLACE FUNCTION holiday_shop.shipping_fee(p_subtotal integer, p_fulfillment text)
RETURNS integer LANGUAGE sql IMMUTABLE STRICT SET search_path TO ''
AS $fee$
  SELECT CASE WHEN p_fulfillment = 'pickup' OR p_subtotal > 10000 THEN 0 ELSE 895 END
$fee$;

UPDATE public.inventory_catalog AS c
SET price_cents = 4500
WHERE c.name IN ('Christmas Collection Hoodie', 'Christmas Collection Crewneck')
  AND c.price_cents IS DISTINCT FROM 4500
  AND EXISTS (
    SELECT 1 FROM public.stock_items s
    JOIN holiday_shop.variants v ON v.stock_id = s.id
    WHERE s.product_name = c.name AND v.family IN ('hoodie', 'crewneck')
  );

UPDATE public.pos_variant_details AS d
SET price_cents = 4500
FROM holiday_shop.variants v JOIN public.stock_items s ON s.id = v.stock_id
WHERE d.stock_id = v.stock_id AND v.family IN ('hoodie', 'crewneck')
  AND s.product_name IN ('Christmas Collection Hoodie', 'Christmas Collection Crewneck')
  AND d.price_cents IS DISTINCT FROM 4500;
