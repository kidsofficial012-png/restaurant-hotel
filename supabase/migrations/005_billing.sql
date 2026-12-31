alter table public.settings add column discount_limit_bp int not null default 1000 check (discount_limit_bp between 0 and 10000);
create table public.shifts (
  id bigint generated always as identity primary key,
  cashier_id uuid not null references public.profiles,
  opened_at timestamptz not null default now(), opening_paisa bigint not null check (opening_paisa >= 0),
  closed_at timestamptz, counted_paisa bigint check (counted_paisa >= 0), expected_paisa bigint
);
create unique index one_open_shift on public.shifts (cashier_id) where closed_at is null;
create table public.bills (
  id bigint generated always as identity primary key,
  session_id bigint not null unique references public.table_sessions,
  subtotal_paisa bigint not null, discount_paisa bigint not null, discount_reason text not null default '',
  service_paisa bigint not null, tax_paisa bigint not null, total_paisa bigint not null,
  created_by uuid not null references public.profiles,
  created_at timestamptz not null default now(), paid_at timestamptz
);
create table public.payments (
  id bigint generated always as identity primary key,
  client_id uuid not null unique,
  bill_id bigint not null references public.bills,
  shift_id bigint not null references public.shifts,
  method text not null check (method in ('cash','card','jazzcash','easypaisa')),
  amount_paisa bigint not null check (amount_paisa > 0),
  reference text not null default '', created_at timestamptz not null default now()
);
create unique index wallet_reference_once on public.payments (method, lower(reference)) where method in ('jazzcash','easypaisa');

create function public.guard_close() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.closed_at is not null and old.closed_at is null
     and not exists (select 1 from public.bills where session_id = new.id and paid_at is not null)
     and exists (select 1 from public.orders where session_id = new.id and status <> 'cancelled') then
    raise exception 'Take payment in Billing first';
  end if;
  return new;
end $$;
create trigger guard_close before update of closed_at on public.table_sessions for each row execute function public.guard_close();

create function public.guard_billed() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if exists (select 1 from public.bills where session_id = new.session_id) then raise exception 'The bill is already made. Ask the cashier.'; end if;
  elsif new.session_id <> old.session_id and exists (select 1 from public.bills where session_id in (old.session_id, new.session_id)) then
    raise exception 'A billed table cannot be merged';
  end if;
  return new;
end $$;
create trigger guard_billed before insert or update of session_id on public.orders for each row execute function public.guard_billed();

create function public.create_bill(p_session bigint, p_discount bigint default 0, p_reason text default '') returns bigint
language plpgsql security definer set search_path = '' as $$
declare t bigint; b bigint; sub bigint; sv bigint; tx bigint; st public.settings;
begin
  if not public.has_role('{cashier,manager,owner}') then raise exception 'Not allowed'; end if;
  select table_id into t from public.table_sessions where id = p_session and closed_at is null;
  if t is null then raise exception 'This table is already closed'; end if;
  perform 1 from public.dining_tables where id = t for update;
  select id into b from public.bills where session_id = p_session;
  if b is not null then return b; end if;
  if exists (select 1 from public.orders where session_id = p_session and status not in ('served','cancelled')) then raise exception 'Serve or cancel every order first'; end if;
  select coalesce(sum(i.qty * i.unit_paisa), 0) into sub from public.order_items i join public.orders o on o.id = i.order_id where o.session_id = p_session and o.status = 'served';
  if sub = 0 then raise exception 'Nothing to bill'; end if;
  if p_discount is null or p_discount < 0 or p_discount > sub then raise exception 'Discount is not valid'; end if;
  if p_discount > 0 and length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'Write a discount reason'; end if;
  select * into st from public.settings where id = 1;
  if not public.has_role('{manager,owner}') and p_discount * 10000 > sub * st.discount_limit_bp then raise exception 'Discount is above your limit'; end if;
  sv := round((sub - p_discount) * st.service_bp / 10000.0);
  tx := round((sub - p_discount) * st.tax_bp / 10000.0);
  insert into public.bills (session_id, subtotal_paisa, discount_paisa, discount_reason, service_paisa, tax_paisa, total_paisa, created_by)
  values (p_session, sub, p_discount, coalesce(p_reason, ''), sv, tx, sub - p_discount + sv + tx, auth.uid()) returning id into b;
  if sub - p_discount + sv + tx = 0 then
    update public.bills set paid_at = now() where id = b;
    update public.table_sessions set closed_at = now() where id = p_session;
  end if;
  return b;
end $$;

create function public.void_bill(p_bill bigint) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.has_role('{manager,owner}') then raise exception 'A manager must void a bill'; end if;
  perform 1 from public.bills where id = p_bill for update;
  if exists (select 1 from public.payments where bill_id = p_bill) then raise exception 'Payment was taken, so this bill cannot be voided'; end if;
  delete from public.bills where id = p_bill and paid_at is null;
  if not found then raise exception 'This bill cannot be voided'; end if;
end $$;

create function public.open_shift(p_opening bigint) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.has_role('{cashier,manager,owner}') then raise exception 'Not allowed'; end if;
  insert into public.shifts (cashier_id, opening_paisa) values (auth.uid(), p_opening);
end $$;

create function public.close_shift(p_counted bigint) returns jsonb language plpgsql security definer set search_path = '' as $$
declare s public.shifts; e bigint;
begin
  if not public.has_role('{cashier,manager,owner}') then raise exception 'Not allowed'; end if;
  if p_counted is null or p_counted < 0 then raise exception 'Enter the counted cash'; end if;
  select * into s from public.shifts where cashier_id = auth.uid() and closed_at is null for update;
  if s.id is null then raise exception 'No open shift'; end if;
  select s.opening_paisa + coalesce(sum(amount_paisa), 0) into e from public.payments where shift_id = s.id and method = 'cash';
  update public.shifts set closed_at = now(), counted_paisa = p_counted, expected_paisa = e where id = s.id;
  return jsonb_build_object('expected', e, 'difference', p_counted - e);
end $$;

create function public.pay_bill(p_client uuid, p_bill bigint, p_method text, p_amount bigint, p_reference text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare sh bigint; b public.bills; paid bigint; ref text := trim(coalesce(p_reference, ''));
begin
  if not public.has_role('{cashier,manager,owner}') then raise exception 'Not allowed'; end if;
  select id into sh from public.shifts where cashier_id = auth.uid() and closed_at is null for update;
  if sh is null then raise exception 'Open your shift first'; end if;
  select * into b from public.bills where id = p_bill for update;
  if b.id is null then raise exception 'Bill not found'; end if;
  if exists (select 1 from public.payments where client_id = p_client and bill_id = p_bill) then return; end if;
  if b.paid_at is not null then raise exception 'This bill is already paid'; end if;
  select coalesce(sum(amount_paisa), 0) into paid from public.payments where bill_id = p_bill;
  if p_amount is null or p_amount <= 0 or p_amount > b.total_paisa - paid then raise exception 'Amount is not valid'; end if;
  if p_method in ('jazzcash','easypaisa') and length(ref) < 4 then raise exception 'Enter the transaction reference'; end if;
  if p_method = 'card' and length(regexp_replace(ref, '[^0-9]', '', 'g')) >= 12 then raise exception 'Never enter a card number. Use the approval code.'; end if;
  insert into public.payments (client_id, bill_id, shift_id, method, amount_paisa, reference) values (p_client, p_bill, sh, p_method, p_amount, ref);
  if paid + p_amount = b.total_paisa then
    update public.bills set paid_at = now() where id = p_bill;
    update public.table_sessions set closed_at = now() where id = b.session_id;
    update public.dining_tables set bill_requested = false, waiter_called = false where id = (select table_id from public.table_sessions where id = b.session_id);
  end if;
end $$;

create function public.day_report(p_date date) returns jsonb language sql stable security definer set search_path = '' as $$
  select case when public.has_role('{cashier,manager,owner}') then (
    select jsonb_build_object('bills', count(*), 'subtotal', coalesce(sum(subtotal_paisa), 0), 'discount', coalesce(sum(discount_paisa), 0),
      'service', coalesce(sum(service_paisa), 0), 'tax', coalesce(sum(tax_paisa), 0), 'total', coalesce(sum(total_paisa), 0),
      'collected', (select coalesce(jsonb_object_agg(method, amount), '{}'::jsonb) from (
        select method, sum(amount_paisa) amount from public.payments where (created_at at time zone 'Asia/Karachi')::date = p_date group by method) m))
    from public.bills where (paid_at at time zone 'Asia/Karachi')::date = p_date) end $$;

alter table public.shifts enable row level security;
alter table public.bills enable row level security;
alter table public.payments enable row level security;
revoke all on public.shifts, public.bills, public.payments from anon, authenticated;
grant select on public.shifts, public.bills, public.payments to authenticated;
create policy shift_read on public.shifts for select to authenticated using (public.has_role('{manager,owner}') or (cashier_id = auth.uid() and public.has_role('{cashier}')));
create policy bill_read on public.bills for select to authenticated using (public.has_role('{cashier,manager,owner}'));
create policy pay_read on public.payments for select to authenticated using (public.has_role('{cashier,manager,owner}'));
