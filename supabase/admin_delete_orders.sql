-- Allow admins to delete orders (and cascade line items) from the admin UI.
-- Run in Supabase SQL editor if delete fails with an RLS error.

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.admins a where a.user_id = auth.uid()
  );
$$;

drop policy if exists orders_admin_delete on public.orders;
create policy orders_admin_delete
  on public.orders
  for delete
  to authenticated
  using (public.is_admin());

drop policy if exists order_items_admin_delete on public.order_items;
create policy order_items_admin_delete
  on public.order_items
  for delete
  to authenticated
  using (public.is_admin());
