-- Register orders (Dec 12, 2026): a paid register sale can become an order for pickup or shipping.
-- Why: the owner sells orders at the register like normal sales, prints an order number on the receipt,
--      collects phone + email, and charges the $8.95 shipping rate when shipped.
-- Affects: NEW table public.pos_orders and NEW function public.pos_record_order only.
--          Existing tables (pos_sales, pos_checkouts, holiday_shop.*) are not changed.
-- Rows: none existing. Each new row points at one existing pos_sales row (unique, cannot be deleted while linked).
-- Rollback: drop function public.pos_record_order(uuid,jsonb); drop table public.pos_orders; drop sequence public.pos_order_number_seq;
--           (sales stay as they are; only the order details would be lost).
create sequence if not exists public.pos_order_number_seq start 1001;

create table if not exists public.pos_orders(
 id uuid primary key default gen_random_uuid(),
 order_number text not null unique default ('PA-'||nextval('public.pos_order_number_seq')),
 sale_id uuid not null unique references public.pos_sales(id) on delete restrict,
 owner_id uuid not null,
 customer_name text not null check (length(customer_name) between 2 and 100),
 phone text not null check (phone ~ '^[0-9+(). -]{7,32}$' and length(regexp_replace(phone,'[^0-9]','','g')) between 7 and 15),
 email text check (email is null or (length(email)<=254 and email ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$')),
 fulfillment text not null check (fulfillment in ('pickup','shipping')),
 address text not null default '' check (length(address)<=300),
 shipping_cents integer not null default 0 check (shipping_cents in (0,895)),
 total_cents integer not null check (total_cents>=0),
 items jsonb not null default '[]'::jsonb,
 note text not null default '' check (length(note)<=300),
 status text not null default 'received' check (status in ('received','ready','shipped','picked_up','cancelled')),
 carrier text check (carrier is null or carrier in ('USPS','UPS','FedEx','Other')),
 tracking_number text check (tracking_number is null or tracking_number ~ '^[A-Za-z0-9-]{5,64}$'),
 customer_id uuid,
 email_sent_at timestamptz,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 check ((fulfillment='shipping')=(shipping_cents=895)),
 check (fulfillment<>'shipping' or length(address)>=10)
);
create index if not exists pos_orders_customer_idx on public.pos_orders(customer_id) where customer_id is not null;
create index if not exists pos_orders_created_idx on public.pos_orders(created_at desc);

alter table public.pos_orders enable row level security;
revoke all on public.pos_orders from anon, authenticated;
grant select on public.pos_orders to authenticated;
drop policy if exists pos_orders_owner_select on public.pos_orders;
create policy pos_orders_owner_select on public.pos_orders for select to authenticated
 using (owner_id=(select auth.uid()) and public.is_persen_admin());
revoke all on sequence public.pos_order_number_seq from anon, authenticated;

-- Called by the signed-in register right after a sale is paid. Safe to retry: one order per sale.
create or replace function public.pos_record_order(p_sale uuid, p_details jsonb)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare s public.pos_sales; o public.pos_orders;
 f text:=p_details->>'fulfillment'; n text:=btrim(coalesce(p_details->>'name',''));
 ph text:=btrim(coalesce(p_details->>'phone','')); e text:=nullif(lower(btrim(coalesce(p_details->>'email',''))),'');
 street text:=btrim(coalesce(p_details->>'street','')); city text:=btrim(coalesce(p_details->>'city',''));
 st text:=upper(btrim(coalesce(p_details->>'state',''))); zip text:=btrim(coalesce(p_details->>'zip',''));
 nt text:=left(btrim(coalesce(p_details->>'note','')),300); addr text:=''; ship_ok boolean;
begin
 if (select auth.uid()) is null or not public.is_persen_admin() then raise exception 'Unauthorized'; end if;
 if jsonb_typeof(p_details) is distinct from 'object' then raise exception 'Check the order details'; end if;
 select * into s from public.pos_sales where id=p_sale and owner_id=(select auth.uid());
 if not found then raise exception 'Paid sale not found'; end if;
 select * into o from public.pos_orders where sale_id=s.id;
 if found then return to_jsonb(o); end if;
 if f is null or f not in ('pickup','shipping') or length(n) not between 2 and 100
    or ph !~ '^[0-9+(). -]{7,32}$' or length(regexp_replace(ph,'[^0-9]','','g')) not between 7 and 15
    or (e is not null and (length(e)>254 or e !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$')) then
  raise exception 'Check the name, phone and email';
 end if;
 if f='shipping' then
  if length(street) not between 5 and 200 or length(city) not between 2 and 100 or st !~ '^[A-Z]{2}$' or zip !~ '^[0-9]{5}(-[0-9]{4})?$' then
   raise exception 'Check the shipping address';
  end if;
  addr:=street||', '||city||', '||st||' '||zip;
  select exists(select 1 from jsonb_array_elements(coalesce(s.snapshot->'items','[]'::jsonb)) i
    where i->>'stock_id' is null and lower(btrim(i->>'name'))='shipping' and (i->>'unit_cents')='895' and (i->>'qty')='1') into ship_ok;
  if not ship_ok then raise exception 'Shipping orders must include the $8.95 shipping line'; end if;
 end if;
 insert into public.pos_orders(sale_id,owner_id,customer_name,phone,email,fulfillment,address,shipping_cents,total_cents,items,note)
 values(s.id,s.owner_id,n,ph,e,f,addr,case when f='shipping' then 895 else 0 end,s.total_cents,coalesce(s.snapshot->'items','[]'::jsonb),nt)
 returning * into o;
 return to_jsonb(o);
end $$;
revoke all on function public.pos_record_order(uuid,jsonb) from public, anon;
grant execute on function public.pos_record_order(uuid,jsonb) to authenticated;
