-- Removes demo dishes and unused demo rooms. Demo rooms with history are hidden.
delete from public.menu_items where name like 'Demo %';
delete from public.categories c where name like 'Demo %' and not exists (select 1 from public.menu_items where category_id = c.id);
delete from public.rooms r where number like 'D10%' and not exists (select 1 from public.bookings where room_id = r.id);
update public.room_types set active = false where name like 'Demo %';
-- Tables are not removed, because some may be your real ones.
