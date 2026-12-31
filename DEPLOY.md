# Deploy (Roman Urdu)
Pehle test: computer par Node.js (LTS) install karein. Windows par `CHECK.bat` par double click karein. Mac/Linux par `(npm install && npm test && npm run build) > result.txt 2>&1`. Fail ho to `result.txt` bhejein.

Demo data (ikhtiyari): SQL Editor mein `supabase/demo_data.sql` chalayein. Live hone se pehle `demo_remove.sql`.
1. Supabase par project banayein. SQL Editor mein `supabase/migrations` ki files 001 se 011 tak tarteeb se chalayein.
2. Authentication mein public sign-up band karein, apna user banayein aur README wali SQL se usay owner banayein.
3. `.env.local` mein Project URL aur publishable key likhein.
4. `npm install`, `npm test`, `npm run build`.
5. Staff function: `npx supabase login`, `npx supabase link`, `npx supabase functions deploy create-staff`.
6. Cloudflare: `npx wrangler login`, phir `npm run deploy`. Aakhir mein website ka link milega.
7. Custom domain: Cloudflare dashboard > Workers > apna project > Settings > Domains.
8. Table QR codes deploy ke baad website se download kar ke print karein.
GitHub par code rakhein to `.env.local` kabhi upload na karein.

## Live hone ke baad check
Naam badlein; Table 15 ka QR order bhejein; cook timer chalayein; waiter se served karein; bill aur payment karein; owner report dekhein; waiter account se owner screen na khule.

# Istemal
- **Owner / Manager:** menu, tables, rooms, stock aur reports apne tabs se. Har hafte Settings > Backup se data download karein.
- **Waiter:** Turn on sound, table chunein, dishes add karein, Send to kitchen. "Ready" par Mark served.
- **Cook:** Turn on sound, Accept, Start, phir Order ready.
- **Cashier:** Open shift, Make bill, payment record karein, din ke aakhir mein cash gin kar Close shift.
- **Reception:** booking check-in, room service, checkout bill. Payment cashier leta hai.
- **Housekeeping:** room ki halat badal kar Save.
