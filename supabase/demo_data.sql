-- Optional test data. Everything named is marked Demo. Remove it with demo_remove.sql.
do $$ begin
  if not exists (select 1 from public.categories where name like 'Demo %') then
    insert into public.categories (name) values ('Demo Karahi'), ('Demo Drinks');
    insert into public.menu_items (category_id, name, price_paisa, prep_minutes, signature)
      select id, 'Demo Chicken Karahi', 180000, 25, true from public.categories where name = 'Demo Karahi';
    insert into public.menu_items (category_id, name, price_paisa, prep_minutes, station)
      select id, 'Demo Mint Margarita', 45000, 5, 'drinks' from public.categories where name = 'Demo Drinks';
    insert into public.dining_tables (number, seats) select n, 4 from generate_series(1, 20) n on conflict do nothing;
    insert into public.room_types (name, rate_paisa, description) values ('Demo Deluxe', 1500000, 'Test room type') on conflict do nothing;
    insert into public.rooms (number, type_id) select n, t.id from public.room_types t, unnest(array['D101','D102']) n where t.name = 'Demo Deluxe' on conflict do nothing;
  end if;
end $$;
