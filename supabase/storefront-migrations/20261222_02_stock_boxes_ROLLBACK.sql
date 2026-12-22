-- Rollback for 20261222_02_stock_boxes.sql. Removes boxes and barcodes.
-- Stock quantities stay exactly as they are. Box names, which item was in which box, and the
-- barcodes are lost, so labels already printed stop matching anything.
drop function if exists public.stock_box_set_items(uuid, uuid[], uuid[]);
drop trigger if exists stock_items_barcode on public.stock_items;
drop function if exists public.stock_items_give_barcode();
alter table public.stock_items drop constraint if exists stock_items_barcode_key;
drop index if exists public.stock_items_box_idx;
alter table public.stock_items drop column if exists box_id;
alter table public.stock_items drop column if exists barcode;
drop table if exists public.stock_boxes;
drop sequence if exists public.stock_barcode_seq;
drop sequence if exists public.stock_box_code_seq;
