# Mess Manager — উন্নয়ন রোডম্যাপ ও release audit

**বর্তমান release scope:** একটি মেসের হিসাব, Supabase sync, Admin/User ও per-user permission, offline PWA এবং optional Android wrapper। ভবিষ্যৎ Multi-Mess ও relational migration আলাদা architecture phase।

## সম্পন্ন ও live

- [x] বাংলা responsive PWA, light/dark/system theme, keyboard focus ও contrast regression checks।
- [x] Monthly ledger: member, meal, deposit, expense, dashboard, statement ও live recalculation।
- [x] Supabase email/password Auth, pending/active/disabled profile lifecycle এবং Admin safeguards।
- [x] ১৮টি grantable permission; default-deny, client guard, server RPC এবং database/RLS enforcement।
- [x] নতুন record ownership; legacy unowned rows Admin-only।
- [x] Server-filtered domain reads, optimistic revision check, realtime revision notification।
- [x] Account-scoped offline pending snapshot, IndexedDB/localStorage fallback, automatic retry এবং baseline-aware merge।
- [x] Append-only database Audit Log: ledger, profile, permission, account lifecycle ও blocked last-admin attempt; Admin-only read।
- [x] JSON backup/restore validation, pre-restore local safety snapshot, preview, CSV/PDF export।
- [x] Native share ও Android Save As backup bridge source; CI platform validation only।
- [x] Service Worker app-shell cache, offline navigation, CDN Supabase library fallback এবং namespace-scoped cache cleanup।
- [x] CSP without unsafe-inline, full SHA-pinned GitHub Actions, Node 24, least-privilege workflow permissions।
- [x] npm production/full audits: ০ vulnerability; esbuild install-script approval exact-version pinned।
- [x] Accessibility contrast/focus/44px target/label-association regression tests।

## বর্তমান নিরাপত্তা ও ডেটাবেস পর্যবেক্ষণ

- Public schema-র পাঁচটি app table-এ RLS enabled।
- Audit Log read policy active Admin-only; UPDATE/DELETE trigger immutable রাখে।
- Storage-এ `profile-images` public-read bucket; upload/update/delete user folder-scoped এবং ৫ MB image limit/type allowlist আছে।
- পাঁচটি authenticated-callable SECURITY DEFINER function Supabase linter-এ warning দেয়: dashboard summary, permitted-state read/write, এবং RLS helper `mess_is_active()`/`mess_is_admin()`। এগুলো ইচ্ছাকৃত API/RLS helper; active-account/permission checks আছে, raw state RPC ছাড়া উন্মুক্ত নয়, anon execute নেই। Trigger/helper SECURITY DEFINER functions-এ client execute revoke করা।
- Supabase leaked-password protection বন্ধ; এটি paid-only Auth feature হলে এই zero-cost project-এ enable করা হবে না।
- Unused index advisory একটি low-severity performance hint; production index usage history না বুঝে index drop করা হবে না।

## Release checks — সর্বশেষ যাচাই

- [x] PR validation, Android platform validation, Pages deployment green।
- [x] Node 20 warning নেই; esbuild install-script review warning version-pinned approval দিয়ে দূর।
- [x] DEP0169 সর্বশেষ workflow logs-এ দেখা যায়নি।
- [ ] DEP0040 এখনও upstream `actions/deploy-pages@v5.0.1` bundled dependency থেকে আসে; consumer-side safe fix নেই। Warning suppress করা হয়নি।
- [x] Production ও full dependency audit ০ vulnerability।
- [ ] Authenticated owner smoke test: দুইটি বাস্তব account দিয়ে positive/negative permission, account switching, profile, backup/restore ও offline/reconnect যাচাই।
- [ ] Repository owner manual settings: main branch protection/ruleset এবং Dependabot security update/alerts settings যাচাই/enable করা।
- [ ] Supabase leaked-password protection paid-only হলে excluded থাকবে।
- [ ] Live browser verification environment/network অনুযায়ী করতে হবে; deployment log একা browser rendering প্রমাণ করে না।

## ইচ্ছাকৃতভাবে deferred architecture work

- [ ] Multi-Mess tenant model: `messes`, `mess_memberships`, tenant-scoped records ও cross-mess RLS। বর্তমান schema single-mess; এই migration production-এ না চালিয়ে আগে আলাদা design, free isolated test database এবং data-preserving migration/rollback verification প্রয়োজন।
- [ ] Shared JSON `mess_state` থেকে relational ledger tables-এ staged migration।
- [ ] Operation-level offline queue, explicit same-record conflict resolution UI এবং multi-device conflict integration tests।
- [ ] Backup checksum, immutable mess identity, schema migration ও cross-device restore verification।
- [ ] Authenticated Android WebView install/update/offline/native-save smoke test। CI-তে APK build/upload ইচ্ছাকৃতভাবে disabled।

## Data safety / scope rules

- Production data/account delete বা reset নয়; production test data নয়।
- Supabase migration history repo filename-এর সঙ্গে পুরোপুরি মেলে না; existing production project-এ migration history reconcile না করে `supabase db push` বা migration re-run নয়।
- Multi-Mess/relational conversion, backup identity change বা conflict-resolution redesign high-risk; isolated zero-cost test environment ও verified rollback ছাড়া production-এ প্রয়োগ নয়।
- কোনো paid service, plan, trial, paid API বা paid hosting নয়।
