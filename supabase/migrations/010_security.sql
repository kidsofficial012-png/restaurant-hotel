-- Visitors who are not signed in may run only the public functions.
do $$ declare r record; begin
  for r in select p.oid::regprocedure as f, p.proname as n from pg_proc p join pg_namespace s on s.oid = p.pronamespace
    where s.nspname = 'public' and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e') loop
    execute format('revoke execute on function %s from public, anon', r.f);
    if r.n <> 'check_guest' then execute format('grant execute on function %s to authenticated', r.f); end if;
    if r.n in ('place_order','guest_view','guest_signal','create_reservation','room_availability','book_room','event_enquiry','submit_feedback') then
      execute format('grant execute on function %s to anon', r.f);
    end if;
  end loop;
end $$;
