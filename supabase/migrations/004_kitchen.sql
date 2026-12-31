alter table public.orders add column accepted_at timestamptz, add column started_at timestamptz,
  add column due_at timestamptz, add column ready_at timestamptz, add column target_minutes int;
alter table public.order_items add column ready boolean not null default false,
  add column station text not null default 'kitchen', add column allergens text not null default '';
update public.order_items i set station = m.station, allergens = m.allergens from public.menu_items m where m.id = i.dish_id;

create function public.copy_dish_info() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  select station, allergens into new.station, new.allergens from public.menu_items where id = new.dish_id;
  new.station := coalesce(new.station, 'kitchen'); new.allergens := coalesce(new.allergens, '');
  return new;
end $$;
create trigger order_item_info before insert on public.order_items for each row execute function public.copy_dish_info();

create function public.server_now() returns timestamptz language sql stable as $$ select now() $$;

create function public.kitchen_action(p_order bigint, p_action text, p_item bigint default null, p_minutes int default null)
returns void language plpgsql security definer set search_path = '' as $$
declare o public.orders; m int;
begin
  if not public.has_role('{cook,manager,owner}') then raise exception 'Not allowed'; end if;
  select * into o from public.orders where id = p_order for update;
  if o.id is null or o.status not in ('pending','accepted','preparing') then raise exception 'This ticket can no longer change'; end if;
  if p_action = 'time' then
    if not public.has_role('{manager,owner}') then raise exception 'Only a manager or owner can change the time'; end if;
    if p_minutes is null or p_minutes not between 1 and 240 then raise exception 'Enter 1 to 240 minutes'; end if;
    update public.orders set target_minutes = p_minutes, due_at = accepted_at + make_interval(mins => p_minutes) where id = p_order;
  elsif p_action = 'accept' and o.status = 'pending' then
    m := coalesce(o.target_minutes, (select max(prep_minutes) from public.order_items where order_id = p_order));
    update public.orders set status = 'accepted', accepted_at = now(), target_minutes = m, due_at = now() + make_interval(mins => m) where id = p_order;
  elsif p_action = 'start' and o.status = 'accepted' then
    update public.orders set status = 'preparing', started_at = now() where id = p_order;
  elsif p_action in ('item','ready') and o.status <> 'pending' then
    update public.order_items set ready = true where order_id = p_order and (p_action = 'ready' or id = p_item);
    if exists (select 1 from public.order_items where order_id = p_order and not ready) then
      update public.orders set status = 'preparing' where id = p_order;
    else update public.orders set status = 'ready', ready_at = now() where id = p_order;
    end if;
  elsif p_action = 'soldout' then
    update public.menu_items set available = false where id = (select dish_id from public.order_items where id = p_item and order_id = p_order);
    if not found then raise exception 'Dish not found'; end if;
  else raise exception 'Do the steps in order';
  end if;
end $$;

create or replace function public.set_order_status(p_order bigint, p_status text, p_reason text default null) returns void language plpgsql security definer set search_path = '' as $$
declare cur text;
begin
  if not public.has_role('{waiter,manager,owner}') then raise exception 'Not allowed'; end if;
  select status into cur from public.orders where id = p_order for update;
  if cur is null or cur in ('served','cancelled') then raise exception 'This order can no longer change'; end if;
  if p_status = 'cancelled' then
    if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'Write a reason'; end if;
    if cur <> 'pending' and not public.has_role('{manager,owner}') then raise exception 'A manager must cancel this order'; end if;
  elsif p_status = 'served' then
    if cur <> 'ready' and not public.has_role('{manager,owner}') then raise exception 'The kitchen has not marked this ready'; end if;
  else raise exception 'Not allowed';
  end if;
  update public.orders set status = p_status, cancel_reason = p_reason where id = p_order;
end $$;

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.orders, public.order_items, public.dining_tables, public.menu_items;
  end if;
end $$;
