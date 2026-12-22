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

- [x] Node.js-ভিত্তিক zero-cost static validation script যোগ করা হয়েছে: `npm test`।
- [x] GitHub Actions validation workflow যোগ করা হয়েছে; ২০২৬-১২-২২ তারিখে সর্বশেষ run সফল (install, plugin build ও project checks)।
- [x] Per-user permission table, default-deny lookup function এবং last-active-admin protection-এর additive SQL migration তৈরি হয়েছে।
- [x] `202612220003_mess_user_permissions.sql`-এ per-user permission table, default-deny lookup ও last-active-admin safeguard তৈরি।
- [x] `202612220004_mess_permission_enforcement.sql`-এ `mess_state` UPDATE-এর server-side permission trigger, array-level add/edit/delete checks, active-user RLS policy ও restore authorization তৈরি; এটি additive migration, বিদ্যমান row rewrite করে না।
- [ ] নতুন `202612220004_mess_permission_enforcement.sql` production Supabase-এ প্রয়োগ ও SQL verification বাকি; অনুমতি ছাড়া production database পরিবর্তন করা হয়নি।
- [x] Cloud module-এ allowlisted permission keys, নিজের/অনুমোদিত Admin-এর permission read এবং Admin-only upsert API যোগ হয়েছে; `src` ও `www` bundle একই রাখা হয়েছে।
- [x] Admin-এর User তালিকায় per-user permission editor UI যোগ হয়েছে; ২১টি allowlisted permission flag দেখা/সংরক্ষণ করা যায়। Migration না থাকলে UI স্পষ্ট error দেখায়।
- [x] User-এর permission অনুযায়ী navigation/action guard যোগ; সক্রিয় User-এর অনুমোদিত write online sync হয়ে database trigger-এ যাচাই হবে।
- [ ] Read permission এখনো database-এ পৃথকভাবে enforce করা যায় না: সক্রিয় সদস্যরা shared `mess_state` JSON পড়তে পারে। এটি ঠিক করতে relational table/RLS migration প্রয়োজন।
- [ ] JSON-এর ভেতরের legacy history এখনো tamper-proof immutable audit log নয়; আলাদা audit_events table প্রয়োজন।
- [ ] `user_management` ও `approval_manage` এখনো Admin-only; এগুলো User-কে delegate করতে হলে `mess_profiles`-এর RLS/API policy আলাদাভাবে সম্প্রসারণ ও পরীক্ষা করতে হবে।
- [ ] দুইটি পৃথক account দিয়ে positive/negative permission matrix এবং concurrent/offline QA বাকি।
- [ ] Multi-Mess tenant migration, record-level relational sync, backup/restore QA ও Android release QA বাকি।

**নিরাপত্তা সীমা:** নতুন `202612220004_mess_permission_enforcement.sql` production-এ প্রয়োগ না হওয়া পর্যন্ত আগের Admin-only `mess_state` write policy-ই কার্যকর থাকবে। Migration প্রয়োগের পর write permission database trigger-এ enforce হবে; তবে shared JSON model-এর কারণে read permission এখনো আলাদা করা যাবে না। UI-তে tab লুকানোকে database read security হিসেবে গণ্য করা যাবে না।

## প্রথম কাজের অগ্রগতি
- [x] Service Worker cache policy: Supabase/third-party/dynamic requests bypass cache; app shell/static assets only.
- [ ] Verify offline navigation and static asset cache behavior on Android WebView + browser.
- [ ] Add automated tests for session switching, permission matrix, offline queue and restore validation.

## ঝুঁকি ও সিদ্ধান্ত
- Full offline sync এবং multi-mess একসঙ্গে চালু করলে conflict ও tenant isolation জটিল হয়; তাই প্রথমে local queue + stable IDs, পরে tenant-aware relational sync।
- Existing JSON state থেকে relational migration এক ধাপে করা হবে না।
- Public profile image bucket বর্তমানে ব্যবহৃত; private/signed URL-এ বদলানোর আগে existing profile images migration পরিকল্পনা প্রয়োজন।
- Service Worker cache is not a data backup. Local database and explicit backup flows remain separate.