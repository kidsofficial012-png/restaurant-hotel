-- Receptionist needs table numbers for the reservation list.
alter policy t_read on public.dining_tables using (public.has_role('{waiter,manager,owner,cashier,cook,receptionist}'));
-- Internal helper: only other database functions call it.
revoke execute on function public.check_guest(text, text) from public, anon, authenticated;
-- Never use up points or a coupon without giving the full discount.
create or replace function public.apply_reward(p_bill bigint, p_phone text default '', p_coupon text default '', p_points int default 0) returns void language plpgsql security definer set search_path = '' as $$
declare b public.bills; c public.customers; k public.coupons; st public.settings; v_add bigint := 0; disc bigint; sv bigint; tx bigint; total bigint;
begin
  if not public.has_role('{cashier,manager,owner}') then raise exception 'Not allowed'; end if;
  select * into b from public.bills where id = p_bill for update;
  if b.id is null or b.paid_at is not null or exists (select 1 from public.payments where bill_id = p_bill) then raise exception 'Add rewards before any payment'; end if;
  if b.rewarded then raise exception 'A reward is already on this bill'; end if;
  if trim(coalesce(p_phone, '')) <> '' then
    select * into c from public.customers where phone = trim(p_phone) for update;
    if c.id is null then raise exception 'No customer has this phone number'; end if;
  end if;
  if trim(coalesce(p_coupon, '')) <> '' then
    select * into k from public.coupons where lower(code) = lower(trim(p_coupon)) and active and uses_left > 0 and (expires_on is null or expires_on >= (now() at time zone 'Asia/Karachi')::date) for update;
    if k.id is null then raise exception 'This coupon is not valid'; end if;
    v_add := round(b.subtotal_paisa * k.percent / 100.0);
  end if;
  if coalesce(p_points, 0) < 0 or coalesce(p_points, 0) > coalesce(c.points, 0) then raise exception 'Not enough points'; end if;
  v_add := v_add + coalesce(p_points, 0) * 100;
  if c.id is null and v_add = 0 then raise exception 'Enter a customer phone or a coupon'; end if;
  if v_add > b.subtotal_paisa - b.discount_paisa then raise exception 'The reward is bigger than the food amount. Use fewer points.'; end if;
  select * into st from public.settings where id = 1;
  disc := least(b.subtotal_paisa, b.discount_paisa + v_add);
  sv := round((b.subtotal_paisa - disc) * st.service_bp / 10000.0);
  tx := round((b.subtotal_paisa - disc) * st.tax_bp / 10000.0);
  total := b.subtotal_paisa - disc + sv + tx + b.room_paisa;
  if total <= 0 then raise exception 'A reward cannot cover the whole bill'; end if;
  update public.bills set discount_paisa = disc, service_paisa = sv, tax_paisa = tx, total_paisa = total, customer_id = c.id, coupon_id = k.id, points_used = coalesce(p_points, 0), rewarded = true where id = b.id;
  update public.coupons set uses_left = uses_left - 1 where id = k.id;
  update public.customers set points = points - coalesce(p_points, 0) where id = c.id;
end $$;
