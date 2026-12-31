# Progress
## Phase 1 (partial)
Written: database, login, roles, owner settings, staff role and enable/disable, theme.
Pending: audit log, lint, React Hook Form.
## Phase 2 (written)
Written: category add/rename/delete/reorder, dish add/edit/delete/reorder, photos, sizes, add-ons, deals with hours, prep time, station, sold out, public menu with search and filters, home photo and signature dishes.
Pending: removing replaced photos from storage; an open page does not switch a timed deal on or off until it reloads or the menu changes.
## Phase 3 (written)
Written: tables, QR codes, QR ordering, waiter floor map, sizes, add-ons, notes, call waiter, request bill, move or merge, serve, cancel, duplicate protection, saved drafts.

## Phase 4 (written)
Written: kitchen tickets, accept/start/item ready/order ready, server deadline timer, colours, manager time change, late count, stations, sold out, sound alerts, Supabase Realtime with polling fallback.
## Phase 5 (written)
Written: server-side bill, discount limit, split equally or by item, cash/card/JazzCash/Easypaisa, 80mm and A4 print, shifts, day report, manager void before payment.
No FBR or SRB POS integration.
## Phase 6 (written)
Written: overview with date filters, best and worst sellers, peak hours, staff, categories, payment methods, preparation times, order search, quantity edits, cancel, refunds, payment removal, expenses, simple profit, audit log, CSV and print.
Charts are plain CSS bars, not Recharts.
## Phase 7 (written)
Written: table reservations without double booking, room types and rooms, room booking, check-in, date changes, room service to kitchen, checkout bill, housekeeping, occupancy and room revenue.
Pending: guest ID details, availability calendar view, checking reservations against opening hours, tax on room rates.
## Phase 8 (written)
Written: stock, purchases, waste, counts, suppliers, recipes with automatic deduction, low stock and expiry alerts, staff account creation, attendance, VIP guest profiles, points (1 per Rs 100, 1 point = Rs 1), coupons, event enquiries with quotation and payments, feedback.
Pending: customer login account, notification centre, staff shift rota, recipes per size, returning stock when a served item is removed. Event payments are not in the sales report or cash drawer. Refunds do not reverse points.
## Phase 9 (written)
Written: installable app, offline banner and screen cache, Urdu with right-to-left layout, function permissions, security headers, owner backup download, DEPLOY.md.
Pending: Vitest and Playwright end-to-end tests, restoring a backup, live deployment.
## Finishing phase (written)
Written: Urdu for staff screen labels, logo, accent colour, demo data and removal, CHECK.bat.
Still pending: Urdu for server error messages and some status messages.
## Checks done
Type check with stand-in library types: passes. 6 small logic tests: pass. Screen-to-database names and arguments: match.
Code review fixes are in 009_fixes.sql (receptionist table access, reward safety) and Crud.tsx (new coupon is active).
## Not tested
npm install, real build, database permission tests, the create-staff function and the app against Supabase have not been run.
## Next
Run npm test and npm run build, fix errors, run npm test and npm run build, fix errors, then deploy.
