-- ==============================================================================
-- InfinityStore: Admin & Management Backend Sync + RLS Policy Fix
-- Run this script once in Supabase Dashboard -> SQL Editor -> New Query
-- Keeps customer data protected from anon reads while ensuring server-side
-- /api/admin-action and /api/orders (using SUPABASE_SERVICE_ROLE_KEY) sync
-- orders, order_items, and products immediately with zero 401/403/400 errors.
-- ==============================================================================

-- 1. Ensure expected columns exist on orders, order_items, products & store_settings
ALTER TABLE IF EXISTS public.orders
  ADD COLUMN IF NOT EXISTS order_number text,
  ADD COLUMN IF NOT EXISTS customer_name text,
  ADD COLUMN IF NOT EXISTS customer_phone text,
  ADD COLUMN IF NOT EXISTS delivery_zone text,
  ADD COLUMN IF NOT EXISTS room_details text,
  ADD COLUMN IF NOT EXISTS delivery_address jsonb,
  ADD COLUMN IF NOT EXISTS delivery_note text,
  ADD COLUMN IF NOT EXISTS items jsonb DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS subtotal numeric DEFAULT 0,
  ADD COLUMN IF NOT EXISTS delivery_fee numeric DEFAULT 0,
  ADD COLUMN IF NOT EXISTS handling_fee numeric DEFAULT 0,
  ADD COLUMN IF NOT EXISTS total numeric DEFAULT 0,
  ADD COLUMN IF NOT EXISTS total_amount numeric DEFAULT 0,
  ADD COLUMN IF NOT EXISTS payment_method text DEFAULT 'COD',
  ADD COLUMN IF NOT EXISTS is_whatsapp_verified boolean DEFAULT false,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now();

ALTER TABLE IF EXISTS public.order_items
  ADD COLUMN IF NOT EXISTS product_name text,
  ADD COLUMN IF NOT EXISTS product_name_snapshot text,
  ADD COLUMN IF NOT EXISTS price numeric DEFAULT 0,
  ADD COLUMN IF NOT EXISTS price_snapshot numeric DEFAULT 0,
  ADD COLUMN IF NOT EXISTS unit_price numeric DEFAULT 0,
  ADD COLUMN IF NOT EXISTS subtotal numeric DEFAULT 0;

ALTER TABLE IF EXISTS public.products
  ADD COLUMN IF NOT EXISTS stock_count integer DEFAULT 0,
  ADD COLUMN IF NOT EXISTS low_stock_threshold integer DEFAULT 10,
  ADD COLUMN IF NOT EXISTS in_stock boolean DEFAULT true,
  ADD COLUMN IF NOT EXISTS is_active boolean DEFAULT true,
  ADD COLUMN IF NOT EXISTS is_popular boolean DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_late_night boolean DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_flash_deal boolean DEFAULT false,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now();

CREATE TABLE IF NOT EXISTS public.store_settings (
  id text PRIMARY KEY,
  is_open boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.admin_runtime_config (
  config_key text PRIMARY KEY,
  config_value text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE IF EXISTS public.admin_runtime_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.admin_runtime_config NO FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.admin_runtime_config FROM anon, authenticated;
GRANT ALL ON TABLE public.admin_runtime_config TO service_role;

-- 2. Keep strict RLS enabled for anon/authenticated, but remove FORCE RLS
--    so server-side service_role always bypasses RLS cleanly without 403 errors
ALTER TABLE IF EXISTS public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.products NO FORCE ROW LEVEL SECURITY;

ALTER TABLE IF EXISTS public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.orders NO FORCE ROW LEVEL SECURITY;

ALTER TABLE IF EXISTS public.order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.order_items NO FORCE ROW LEVEL SECURITY;

ALTER TABLE IF EXISTS public.inventory_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.inventory_transactions NO FORCE ROW LEVEL SECURITY;

ALTER TABLE IF EXISTS public.order_status_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.order_status_history NO FORCE ROW LEVEL SECURITY;

ALTER TABLE IF EXISTS public.store_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.store_settings NO FORCE ROW LEVEL SECURITY;

-- 3. Grant full server-side service_role privileges on all operational tables
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT ALL ON TABLE public.products TO service_role;
GRANT ALL ON TABLE public.orders TO service_role;
GRANT ALL ON TABLE public.order_items TO service_role;
GRANT ALL ON TABLE public.store_settings TO service_role;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;

-- 4. Update is_verified_admin() so service_role is always recognized cleanly
CREATE OR REPLACE FUNCTION public.is_verified_admin()
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  jwt_role text;
BEGIN
  IF auth.role() = 'service_role'
     OR current_setting('request.jwt.claim.role', true) = 'service_role' THEN
    RETURN true;
  END IF;

  IF auth.uid() IS NULL THEN
    RETURN false;
  END IF;

  jwt_role := auth.jwt() -> 'app_metadata' ->> 'role';
  IF jwt_role IN ('admin', 'super_admin', 'staff') THEN
    RETURN true;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.admin_users au
    WHERE au.user_id = auth.uid()
      AND au.is_active = true
      AND au.role IN ('staff', 'admin', 'super_admin')
  ) THEN
    RETURN true;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.user_roles ur
    WHERE ur.user_id = auth.uid()
      AND ur.role IN ('staff', 'admin', 'super_admin')
  ) THEN
    RETURN true;
  END IF;

  RETURN false;
END;
$$;

-- 5. SECURITY DEFINER helper so anon order_items insert can validate its parent order
--    without opening public SELECT on orders
CREATE OR REPLACE FUNCTION public.is_recent_pending_order(p_order_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.orders o
    WHERE o.id = p_order_id
      AND lower(COALESCE(o.status, 'pending')) = 'pending'
      AND o.created_at > now() - interval '15 minutes'
  );
$$;

REVOKE ALL ON FUNCTION public.is_recent_pending_order(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_recent_pending_order(uuid) TO anon, authenticated, service_role;

DROP POLICY IF EXISTS "Validated public order_items insert" ON public.order_items;
CREATE POLICY "Validated public order_items insert"
  ON public.order_items
  FOR INSERT
  WITH CHECK (
    quantity > 0
    AND COALESCE(price_snapshot, price, unit_price, 0) >= 0
    AND public.is_recent_pending_order(order_id)
  );

-- 6. Reload PostgREST schema cache immediately
NOTIFY pgrst, 'reload schema';
