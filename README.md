# Setup (Roman Urdu)
1. supabase.com par free project banayein.
2. SQL Editor mein `supabase/migrations/001_phase1.sql` aur phir `002_menu.sql`, `003_orders.sql`, `004_kitchen.sql`, `005_billing.sql`, `006_reports.sql`, `007_hotel.sql`, `008_business.sql` aur `009_fixes.sql` poora chalayein. Agar 001 pehle chala chuke hain to sirf 002 chalayein.
3. Authentication settings mein public sign-up band karein. Phir Authentication > Users se apna user (email, password) banayein.
4. SQL Editor mein apna email likh kar chalayein:
   `update public.profiles set role='owner' where id=(select id from auth.users where email='you@example.com');`
5. `.env.example` ko `.env.local` naam se copy karein aur Project URL aur anon key likhein. service_role key kabhi na likhein.
6. `npm install`, phir `npm run dev`.
7. Cloudflare par deploy: `npx wrangler login`, phir `npm run deploy`. Deploy `.env.local` wali values build mein shamil karta hai.

`VITE_SUPABASE_ANON_KEY` mein publishable key (`sb_publishable_...`) likhein. Secret key kabhi frontend mein na likhein.

Staff account app se banane ke liye function deploy karein: `npx supabase login`, phir `npx supabase link`, phir `npx supabase functions deploy create-staff`.
