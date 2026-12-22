# Mess Manager — উন্নয়ন রোডম্যাপ

**সিদ্ধান্ত:** ব্যবহার: Single Mess ও Multi-Mess (both); Permission: Flexible; Offline: Full Offline; অগ্রাধিকার: Balanced.

## লক্ষ্য ও নীতিমালা
- বিদ্যমান ব্যবহারকারীর ডেটা, Supabase account ও local backup অক্ষত রেখে ধাপে ধাপে পরিবর্তন।
- বাংলা হবে অ্যাপের একমাত্র UI ভাষা।
- Offline-এ লেখা/সম্পাদনা স্থানীয়ভাবে সংরক্ষিত হবে; সংযোগ ফিরলে queue থেকে sync হবে।
- প্রতিটি মেসের ডেটা tenant-scoped হবে; কোনো মেসের সদস্য অন্য মেসের তথ্য দেখতে পাবে না।
- অনুমতি UI-তে লুকানো/disable করার পাশাপাশি database RLS-এ enforce করতে হবে।
- destructive migration-এর আগে backup, migration validation ও rollback plan বাধ্যতামূলক।
- PR merge বা production database পরিবর্তন আলাদা অনুমোদন ছাড়া করা হবে না।

## ধাপ 0 — Baseline ও release safety
- বর্তমান branch, PR, migrations, build workflow ও data model নথিভুক্ত করা।
- Login/logout/account switching, profile/image, admin user management, backup/restore-এর regression checklist।
- Build ও lint/test automation-এর ঘাটতি চিহ্নিত করা।
**Done when:** reproducible build এবং critical flows-এর baseline test/checklist আছে।

## ধাপ 1 — Stability ও offline foundation
- Service Worker-এ শুধু same-origin app shell/static assets cache; Supabase API/Auth/Storage/Realtime বা অন্য dynamic response কখনো cache নয়।
- Cache versioning, safe navigation fallback, update/reload behavior।
- Offline status indicator, pending sync count এবং last successful sync time।
- Local write queue: stable operation ID, createdAt, retry/backoff, idempotency এবং failed item review।
- Local persistence-এ schema version ও migration strategy; বিদ্যমান LocalStorage data হারানো যাবে না।
**Done when:** airplane mode-এ meal/deposit/expense changes সংরক্ষিত থাকে এবং network ফিরলে duplicate ছাড়া sync হয়।

## ধাপ 2 — Flexible Permission
- Permission catalog: dashboard/report view, members view/manage, meals view/add/edit/delete, deposits view/add/edit/delete, expenses view/add/edit/delete, backup/export, user management, settings, approval।
- Admin per-user permission preset ও custom override নির্ধারণ করতে পারবে।
- Owner/admin safeguards: শেষ active admin-কে demote/disable করা যাবে না; নিজের critical permission অপসারণে confirmation।
- Frontend guard + server-side/RLS enforcement; default deny।
- Permission changes ও approval actions immutable audit log-এ যাবে।
**Done when:** দুইটি আলাদা user account দিয়ে positive ও negative access tests pass করে।

## ধাপ 3 — Multi-Mess model
- messes, mess_memberships, mess_settings এবং membership role/permission।
- প্রতিটি domain record-এ mess_id; current mess selector ও membership-aware UI।
- Existing single-mess data-র জন্য একবারের safe migration: existing account/data-কে একটি default mess-এ bind করা।
- RLS policies সব read/write-এ mess_id membership enforce করবে।
**Done when:** একই user একাধিক মেসে যুক্ত হতে পারে এবং cross-mess access tests fail-closed থাকে।

## ধাপ 4 — Structured data ও sync
- বর্তমান mess_state JSON model থেকে ধাপে ধাপে relational tables: members, meals, deposits, expenses, settings, audit_events।
- Dual-read/compatibility layer ও migration verification; সফল যাচাইয়ের আগে legacy data drop নয়।
- Record-level sync, optimistic concurrency, conflict UI (keep local/use server/manual merge)।
- Realtime invalidation এবং offline operation replay।
**Done when:** concurrent edits silently overwrite করে না এবং conflict স্পষ্টভাবে resolve করা যায়।

## ধাপ 5 — Backup, restore ও audit
- Versioned JSON export, checksum/schema validation, mess identity check।
- Restore-এর আগে automatic safety snapshot; dry-run summary ও explicit confirmation।
- Local backup এবং device file save/share; cloud backup optional, encrypted-at-rest policy যাচাই।
- Activity Center-এ actor, timestamp, entity, before/after, reason ও sync status।
**Done when:** malformed/wrong-mess backup reject হয় এবং restore rollback test pass করে।

## ধাপ 6 — UI/UX
- Dashboard, Members, Meals, Deposits, Expenses, Reports, Management/Settings navigation।
- বাংলা labels, responsive mobile-first layout, accessible contrast/tap targets।
- Backup Center ও Activity Center; duplicate settings সরলীকরণ।
- Empty/loading/error/offline states এবং form validation।
**Done when:** common tasks কম ধাপে সম্পন্ন হয় এবং mobile viewport regression pass করে।

## ধাপ 7 — Advanced features
- Member join/leave dates, monthly statement, archive।
- Recurring expenses (বুয়ার বেতন, ভাড়া, গ্যাস/পানি/বিদ্যুৎ)।
- Payment methods ও receipt attachments।
- Monthly close, carry-forward balance, reminders, analytics।
- WhatsApp share/export; automated notification only after opt-in and permission review।

## ধাপ 8 — QA ও release
- Unit, integration, RLS/security, offline/online, migration, backup/restore এবং Android smoke tests।
- GitHub Actions: build, static checks, test, artifact retention।
- Release notes, versioning, migration guide ও rollback steps।
- PR review শেষে user approval ছাড়া merge নয়।

## বর্তমান বাস্তবায়ন অবস্থা (২০২৬-১২-২২)

### সম্পন্ন ও Live
- [x] বাংলা UI, responsive web app এবং Android APK build workflow।
- [x] Supabase email/password authentication, profile ও profile-image upload flow।
- [x] Admin/User profile, user management এবং per-user ২১টি permission key-এর UI/API।
- [x] `202612220001` থেকে `202612220004` পর্যন্ত migration-গুলো ব্যবহারকারী production Supabase-এ প্রয়োগ করেছেন বলে নিশ্চিত করেছেন; permission trigger verification-ও সফল হয়েছে।
- [x] `mess_state`-এ write permission-এর database trigger/RLS enforcement যোগ হয়েছে।
- [x] Service Worker কেবল app shell/static assets cache করে; Supabase/third-party/dynamic response cache করে না।
- [x] জমার তথ্য সম্পাদনা এবং Admin-এর history clear action যোগ হয়েছে; PR #8 merge ও Live deployment সফল।
- [x] GitHub Pages deployment এবং Android APK build (২০২৬-১২-২২-এর সর্বশেষ release commit) সফল।

### আংশিক বাস্তবায়িত — আরও QA দরকার
- [~] Offline sync-এ IndexedDB-তে প্রতি user-এর জন্য একটি pending state snapshot রাখা হয়; stable operation queue নয়। Server revision বদলে গেলে auto-merge না করে pending snapshot block হয় এবং Admin review দরকার হয়।
- [~] Backup JSON export ও restore আছে; restore-এর আগে local safety snapshot রাখা হয়। তবে checksum, schema migration, dry-run preview এবং automated rollback verification এখনো সম্পূর্ণ নয়।
- [~] Activity history-তে app-level event রাখা হয়; এটি immutable/tamper-proof audit_events table নয়।
- [~] Write permission database-এ enforce হয়; কিন্তু shared `mess_state` JSON-এর কারণে active member-দের read access এখনো আলাদা domain অনুযায়ী সীমাবদ্ধ নয়।
- [~] PR #9-এ dependency audit যোগ হচ্ছে। npm audit-এ high-severity issue build-time/dev dependency-তে পাওয়া গেছে; production dependency audit আলাদা gate, build-tool advisory-ও report করা হবে। Major version force-upgrade করা হয়নি।

### বাকি কাজ
- [ ] দুইটি পৃথক account দিয়ে permission positive/negative matrix, account switching এবং unauthorized action-এর live QA।
- [ ] Offline airplane-mode test: local save, reconnect, retry, conflict review এবং duplicate prevention।
- [ ] Backup/restore malformed file, wrong app/version, wrong mess identity, restore safety snapshot এবং large file test।
- [ ] Multi-Mess tenant model: `messes`, `mess_memberships`, mess-scoped records ও read/write RLS; এখনো বাস্তবায়িত নয়।
- [ ] `mess_state` থেকে relational tables-এ ধাপে ধাপে migration এবং record-level concurrency/conflict resolution।
- [ ] Immutable audit_events table এবং per-domain read isolation।
- [ ] Android WebView smoke test, app update/cache behavior এবং APK install/backup-save QA।
- [ ] Automated integration/RLS/offline/restore tests ও release checklist।

**Production safety:** ব্যবহারকারীর নিশ্চিতকরণ ছাড়া Supabase-এ নতুন migration প্রয়োগ করা হবে না। Existing data বা production account-এ destructive পরিবর্তন করা হবে না। Shared JSON read model-কে per-user data isolation হিসেবে দাবি করা যাবে না।

## ঝুঁকি ও সিদ্ধান্ত
- Full offline sync এবং multi-mess একসঙ্গে চালু করলে conflict ও tenant isolation জটিল হয়; তাই প্রথমে local queue + stable IDs, পরে tenant-aware relational sync।
- Existing JSON state থেকে relational migration এক ধাপে করা হবে না।
- Public profile image bucket বর্তমানে ব্যবহৃত; private/signed URL-এ বদলানোর আগে existing profile images migration পরিকল্পনা প্রয়োজন।
- Service Worker cache is not a data backup. Local database and explicit backup flows remain separate.