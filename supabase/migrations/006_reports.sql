create table public.audit_log (
  id bigint generated always as identity primary key, at timestamptz not null default now(),
  user_id uuid, action text not null, entity text not null, entity_id text, reason text, detail jsonb
);
create table public.refunds (
  id bigint generated always as identity primary key,
  bill_id bigint not null references public.bills, shift_id bigint references public.shifts,
  method text not null check (method in ('cash','card','jazzcash','easypaisa')),
  amount_paisa bigint not null check (amount_paisa > 0), reason text not null,
  created_by uuid not null references public.profiles, created_at timestamptz not null default now()
);
create table public.expenses (
  id bigint generated always as identity primary key,
  spent_on date not null, category text not null check (length(trim(category)) >= 2), note text not null default '',
  amount_paisa bigint not null check (amount_paisa > 0)
);

create function public.log_change() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.audit_log (user_id, action, entity, entity_id, detail)
  values (auth.uid(), lower(tg_op), tg_table_name, coalesce(to_jsonb(new), to_jsonb(old))->>'id', jsonb_build_object('old', to_jsonb(old), 'new', to_jsonb(new)));
  return coalesce(new, old);
end $$;
create trigger audit after update on public.settings for each row execute function public.log_change();
create trigger audit after update of price_paisa, deal_paisa or delete on public.menu_items for each row execute function public.log_change();
create trigger audit after update of role, active on public.profiles for each row execute function public.log_change();
create trigger audit after update of status on public.orders for each row when (new.status = 'cancelled') execute function public.log_change();
create trigger audit after delete on public.bills for each row execute function public.log_change();
create trigger audit_discount after insert on public.bills for each row when (new.discount_paisa > 0) execute function public.log_change();
create trigger audit after delete on public.expenses for each row execute function public.log_change();

create function public.edit_item(p_item bigint, p_qty int, p_reason text) returns void language plpgsql security definer set search_path = '' as $$
declare i public.order_items; o public.orders;
begin
  if not public.has_role('{manager,owner}') then raise exception 'Not allowed'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'Write a reason'; end if;
  if p_qty is null or p_qty not between 0 and 50 then raise exception 'Quantity must be 0 to 50'; end if;
  select * into i from public.order_items where id = p_item;
  select * into o from public.orders where id = i.order_id for update;
  if o.id is null or o.status = 'cancelled' then raise exception 'This item cannot be changed'; end if;
  perform 1 from public.dining_tables where id = (select table_id from public.table_sessions where id = o.session_id) for update;
  if exists (select 1 from public.bills where session_id = o.session_id) then raise exception 'The bill is already made'; end if;
  if p_qty > 0 then update public.order_items set qty = p_qty where id = p_item;
  elsif (select count(*) from public.order_items where order_id = o.id) = 1 then
    update public.orders set status = 'cancelled', cancel_reason = p_reason where id = o.id;
  else delete from public.order_items where id = p_item;
  end if;
  insert into public.audit_log (user_id, action, entity, entity_id, reason, detail)
  values (auth.uid(), 'edit', 'order_items', p_item::text, p_reason, jsonb_build_object('old', jsonb_build_object('qty', i.qty), 'new', jsonb_build_object('qty', p_qty, 'name', i.name)));
end $$;

create function public.refund(p_bill bigint, p_amount bigint, p_method text, p_reason text) returns void language plpgsql security definer set search_path = '' as $$
declare b public.bills; sh bigint; done bigint;
begin
  if not public.has_role('{manager,owner}') then raise exception 'A manager must refund'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'Write a reason'; end if;
  select * into b from public.bills where id = p_bill for update;
  if b.paid_at is null then raise exception 'Only a paid bill can be refunded'; end if;
  select coalesce(sum(amount_paisa), 0) into done from public.refunds where bill_id = p_bill;
  if p_amount is null or p_amount <= 0 or p_amount > b.total_paisa - done then raise exception 'Refund amount is not valid'; end if;
  select id into sh from public.shifts where cashier_id = auth.uid() and closed_at is null for update;
  if p_method = 'cash' and sh is null then raise exception 'Open your shift before a cash refund'; end if;
  insert into public.refunds (bill_id, shift_id, method, amount_paisa, reason, created_by) values (p_bill, sh, p_method, p_amount, p_reason, auth.uid());
  insert into public.audit_log (user_id, action, entity, entity_id, reason, detail)
  values (auth.uid(), 'refund', 'bills', p_bill::text, p_reason, jsonb_build_object('new', jsonb_build_object('amount_paisa', p_amount, 'method', p_method)));
end $$;

create function public.void_payment(p_payment bigint, p_reason text) returns void language plpgsql security definer set search_path = '' as $$
declare p public.payments;
begin
  if not public.has_role('{manager,owner}') then raise exception 'A manager must remove a payment'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'Write a reason'; end if;
  select * into p from public.payments where id = p_payment;
  perform 1 from public.bills where id = p.bill_id and paid_at is null for update;
  if not found then raise exception 'Use a refund for a paid bill'; end if;
  if exists (select 1 from public.shifts where id = p.shift_id and closed_at is not null) then raise exception 'That shift is already closed'; end if;
  delete from public.payments where id = p_payment;
  insert into public.audit_log (user_id, action, entity, entity_id, reason, detail)
  values (auth.uid(), 'remove', 'payments', p_payment::text, p_reason, jsonb_build_object('old', to_jsonb(p)));
end $$;

create or replace function public.close_shift(p_counted bigint) returns jsonb language plpgsql security definer set search_path = '' as $$
declare s public.shifts; e bigint;
begin
  if not public.has_role('{cashier,manager,owner}') then raise exception 'Not allowed'; end if;
  if p_counted is null or p_counted < 0 then raise exception 'Enter the counted cash'; end if;
  select * into s from public.shifts where cashier_id = auth.uid() and closed_at is null for update;
  if s.id is null then raise exception 'No open shift'; end if;
  e := s.opening_paisa
    + (select coalesce(sum(amount_paisa), 0) from public.payments where shift_id = s.id and method = 'cash')
    - (select coalesce(sum(amount_paisa), 0) from public.refunds where shift_id = s.id and method = 'cash');
  update public.shifts set closed_at = now(), counted_paisa = p_counted, expected_paisa = e where id = s.id;
  return jsonb_build_object('expected', e, 'difference', p_counted - e);
end $$;

create function public.sales_report(p_from date, p_to date) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r jsonb;
begin
  if not public.has_role('{manager,owner}') then raise exception 'Not allowed'; end if;
  with b as (select *, (paid_at at time zone 'Asia/Karachi')::date as day from public.bills where (paid_at at time zone 'Asia/Karachi')::date between p_from and p_to),
  i as (select x.*, o.waiter_id from public.order_items x join public.orders o on o.id = x.order_id join b on b.session_id = o.session_id where o.status = 'served'),
  o as (select * from public.orders where (created_at at time zone 'Asia/Karachi')::date between p_from and p_to and status <> 'cancelled'),
  f as (select * from public.refunds where (created_at at time zone 'Asia/Karachi')::date between p_from and p_to),
  e as (select * from public.expenses where spent_on between p_from and p_to),
  names as (select name from public.menu_items union select name from i)
  select jsonb_build_object(
    'bills', (select count(*) from b),
    'sales', (select coalesce(sum(total_paisa), 0) from b),
    'discount', (select coalesce(sum(discount_paisa), 0) from b),
    'tax', (select coalesce(sum(tax_paisa), 0) from b),
    'refunds', (select coalesce(sum(amount_paisa), 0) from f),
    'expenses', (select coalesce(sum(amount_paisa), 0) from e),
    'orders', (select count(*) from o),
    'occupied', (select count(*) from public.table_sessions where closed_at is null),
    'late_now', (select count(*) from public.orders where status in ('accepted','preparing') and due_at < now()),
    'prep_minutes', (select round(avg(extract(epoch from ready_at - accepted_at)) / 60, 1) from o where ready_at is not null),
    'late_orders', (select count(*) from o where ready_at > due_at),
    'by_day', (select coalesce(jsonb_agg(jsonb_build_object('label', day, 'value', v) order by day), '[]') from (select day, sum(total_paisa) v from b group by day) x),
    'by_hour', (select coalesce(jsonb_agg(jsonb_build_object('label', h, 'value', v) order by h), '[]') from (select extract(hour from created_at at time zone 'Asia/Karachi')::int h, count(*) v from o group by 1) x),
    'items', (select coalesce(jsonb_agg(jsonb_build_object('label', name, 'qty', q, 'value', v) order by q desc, name), '[]') from (select n.name, coalesce(sum(i.qty), 0) q, coalesce(sum(i.qty * i.unit_paisa), 0) v from names n left join i on i.name = n.name group by n.name) x),
    'categories', (select coalesce(jsonb_agg(jsonb_build_object('label', name, 'value', v) order by v desc), '[]') from (select coalesce(c.name, 'Removed dishes') as name, sum(i.qty * i.unit_paisa) v from i left join public.menu_items m on m.id = i.dish_id left join public.categories c on c.id = m.category_id group by 1) x),
    'methods', (select coalesce(jsonb_agg(jsonb_build_object('label', method, 'value', v)), '[]') from (select method, sum(amount_paisa) v from public.payments where (created_at at time zone 'Asia/Karachi')::date between p_from and p_to group by method) x),
    'staff', (select coalesce(jsonb_agg(jsonb_build_object('label', name, 'value', v) order by v desc), '[]') from (select coalesce(p.full_name, 'QR orders') as name, sum(i.qty * i.unit_paisa) v from i left join public.profiles p on p.id = i.waiter_id group by 1) x)
  ) into r;
  return r;
end $$;

create or replace function public.day_report(p_date date) returns jsonb language sql stable security definer set search_path = '' as $$
  select case when public.has_role('{cashier,manager,owner}') then (
    select jsonb_build_object('bills', count(*), 'subtotal', coalesce(sum(subtotal_paisa), 0), 'discount', coalesce(sum(discount_paisa), 0),
      'service', coalesce(sum(service_paisa), 0), 'tax', coalesce(sum(tax_paisa), 0), 'total', coalesce(sum(total_paisa), 0),
      'refunds', (select coalesce(sum(amount_paisa), 0) from public.refunds where (created_at at time zone 'Asia/Karachi')::date = p_date),
      'collected', (select coalesce(jsonb_object_agg(method, amount), '{}'::jsonb) from (
        select method, sum(amount_paisa) amount from public.payments where (created_at at time zone 'Asia/Karachi')::date = p_date group by method) m))
    from public.bills where (paid_at at time zone 'Asia/Karachi')::date = p_date) end $$;

alter table public.audit_log enable row level security;
alter table public.refunds enable row level security;
alter table public.expenses enable row level security;
revoke all on public.audit_log, public.refunds, public.expenses from anon, authenticated;
grant select on public.audit_log, public.refunds, public.expenses to authenticated;
grant insert (spent_on, category, note, amount_paisa), delete on public.expenses to authenticated;
create policy audit_read on public.audit_log for select to authenticated using (public.has_role('{owner}'));
create policy refund_read on public.refunds for select to authenticated using (public.has_role('{cashier,manager,owner}'));
create policy expense_all on public.expenses for all to authenticated using (public.has_role('{manager,owner}')) with check (public.has_role('{manager,owner}'));
