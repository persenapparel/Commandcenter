-- Stock boxes and barcodes (Dec 22, 2026). Storefront project (icxeuhkqxxhdkfdappio).
-- 1. Every stock row (one product, color and size) gets its own barcode, made here: PA000001, PA000002...
--    All black medium 64000 tees share one code. Rows that exist today get one now; new rows get one
--    when they are saved, whichever screen saves them.
-- 2. Boxes: stock_boxes (name, where it sits, a note, its own code BX0001...). A stock row can sit in
--    one box (stock_items.box_id). Deleting a box only empties it: the stock stays.
-- 3. stock_box_set_items: put stock rows into a box, or take them out, in one step (owner only).
-- Owner-only, like the rest of Stock. Rollback: 20261222_02_stock_boxes_ROLLBACK.sql.

create sequence if not exists public.stock_barcode_seq;
create sequence if not exists public.stock_box_code_seq;
revoke all on sequence public.stock_barcode_seq, public.stock_box_code_seq from public, anon, authenticated;
-- A new box takes the next box code from its default, so owners need to use that one sequence.
grant usage on sequence public.stock_box_code_seq to authenticated;

create table if not exists public.stock_boxes (
  id uuid primary key default gen_random_uuid(),
  code text not null unique default ('BX' || lpad(nextval('public.stock_box_code_seq')::text, 4, '0')),
  name text not null check (char_length(btrim(name)) between 1 and 80),
  location text not null default '' check (char_length(location) <= 80),
  note text not null default '' check (char_length(note) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.stock_boxes is 'Labeled boxes of stock. Owner-only. Contents are stock_items.box_id.';
create unique index if not exists stock_boxes_name_ci on public.stock_boxes (lower(btrim(name)));
alter table public.stock_boxes enable row level security;
drop policy if exists "persen owners manage stock boxes" on public.stock_boxes;
create policy "persen owners manage stock boxes" on public.stock_boxes
  for all to authenticated using (public.is_persen_admin()) with check (public.is_persen_admin());
revoke all on public.stock_boxes from anon;
grant select, insert, update, delete on public.stock_boxes to authenticated;

alter table public.stock_items add column if not exists barcode text;
alter table public.stock_items add column if not exists box_id uuid references public.stock_boxes(id) on delete set null;
create index if not exists stock_items_box_idx on public.stock_items (box_id);

-- Codes for the rows that exist now, oldest first, then the rule for new rows.
update public.stock_items s set barcode = 'PA' || lpad(nextval('public.stock_barcode_seq')::text, 6, '0')
  from (select id from public.stock_items where barcode is null order by updated_at, sku) o
  where s.id = o.id;

create or replace function public.stock_items_give_barcode()
returns trigger language plpgsql security definer set search_path = ''
as $function$
begin
  -- A new row always gets the next code; an existing row keeps the one it has.
  if tg_op = 'INSERT' then
    new.barcode := 'PA' || lpad(nextval('public.stock_barcode_seq')::text, 6, '0');
  elsif new.barcode is distinct from old.barcode then
    new.barcode := old.barcode;
  end if;
  return new;
end
$function$;
revoke all on function public.stock_items_give_barcode() from public, anon, authenticated;
drop trigger if exists stock_items_barcode on public.stock_items;
create trigger stock_items_barcode before insert or update on public.stock_items
  for each row execute function public.stock_items_give_barcode();

alter table public.stock_items alter column barcode set not null;
alter table public.stock_items drop constraint if exists stock_items_barcode_key;
alter table public.stock_items add constraint stock_items_barcode_key unique (barcode);

create or replace function public.stock_box_set_items(p_box uuid, p_add uuid[] default '{}', p_remove uuid[] default '{}')
returns jsonb language plpgsql security definer set search_path = ''
as $function$
declare v_in int := 0; v_out int := 0;
begin
  if auth.uid() is null or not public.is_persen_admin() then raise exception 'Owner access required'; end if;
  if not exists (select 1 from public.stock_boxes where id = p_box) then raise exception 'That box no longer exists'; end if;
  if coalesce(array_length(p_add, 1), 0) + coalesce(array_length(p_remove, 1), 0) = 0 then raise exception 'Choose something to put in or take out'; end if;
  if coalesce(array_length(p_add, 1), 0) + coalesce(array_length(p_remove, 1), 0) > 1000 then raise exception 'Move 1000 or fewer at a time'; end if;
  if exists (select 1 from unnest(coalesce(p_add, '{}')) a join unnest(coalesce(p_remove, '{}')) r on a = r) then
    raise exception 'The same item is being put in and taken out';
  end if;
  if (select count(*) from public.stock_items where id = any(coalesce(p_add, '{}'))) <> (select count(distinct a) from unnest(coalesce(p_add, '{}')) a) then
    raise exception 'Some of those items no longer exist. Refresh and try again';
  end if;
  update public.stock_items set box_id = p_box, updated_at = updated_at where id = any(coalesce(p_add, '{}'));
  get diagnostics v_in = row_count;
  update public.stock_items set box_id = null where id = any(coalesce(p_remove, '{}')) and box_id = p_box;
  get diagnostics v_out = row_count;
  update public.stock_boxes set updated_at = now() where id = p_box;
  return jsonb_build_object('put_in', v_in, 'taken_out', v_out);
end
$function$;
revoke all on function public.stock_box_set_items(uuid, uuid[], uuid[]) from public, anon;
grant execute on function public.stock_box_set_items(uuid, uuid[], uuid[]) to authenticated;
