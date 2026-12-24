# Mess Manager — Supabase Online Sync setup

এই guide বর্তমান single-mess architecture-এর জন্য। Supabase Free project-এর free limits-এর মধ্যে থাকুন; কোনো paid plan, paid add-on বা trial প্রয়োজন নেই।

## 1. Supabase project ও key

1. Supabase-এ project তৈরি/ব্যবহার করুন।
2. Project Settings → API থেকে Project URL ও **Publishable key** নিন (পুরোনো project হলে anon/public key)।
3. Browser, PWA বা APK-তে কখনো service_role/secret key দেবেন না।
4. Authentication-এ Email/Password provider চালু রাখুন। Email confirmation চালু থাকলে signup-এর পর email confirm করতে হবে।

## 2. Database migrations

Fresh project-এ repository-র `supabase/migrations/` directory-র SQL files filename/version order-এ একবার করে প্রয়োগ করুন:

1. `202612210001_mess_admin_user_sync.sql`
2. `202612220001_mess_member_profiles.sql`
3. `202612220002_mess_profile_images.sql`
4. `202612220003_mess_user_permissions.sql`
5. `202612220004_mess_permission_enforcement.sql`
6. `202612220005_server_read_permissions.sql`
7. `202612230001_record_ownership_and_user_crud.sql`
8. `202612230002_admin_restore_and_member_delete_guard.sql`
9. `20261223095131_lock_down_internal_security_definer_functions.sql`
10. `20261223095230_restore_authenticated_rls_helper_execution.sql`
11. `20261223095800_optimize_mess_profile_and_permission_rls.sql`
12. `20261223112506_permission_matrix_enforcement.sql`
13. `20261223113540_append_only_audit_log.sql`
14. `20261223113656_audit_log_index_tuning.sql`
15. `20261223113730_audit_log_payload_redaction.sql`
16. `20261223114802_profile_permission_audit.sql`
17. `20261223122307_auth_account_lifecycle_and_last_admin_audit.sql`

Supabase Dashboard → SQL Editor-এ প্রতিটি file-এর সম্পূর্ণ SQL আলাদা query হিসেবে filename order-এ চালানো যায়। Fresh project ছাড়া migration history যাচাই না করে এগুলো পুনরায় চালাবেন না।

**Existing production project-এর সতর্কতা:** migration history-তে কিছু migration server-generated version/name-এ নথিভুক্ত, যা repository filename-এর সঙ্গে হুবহু মেলে না। তাই production project-এ সরাসরি `supabase db push`, migration repair, বা SQL পুনরায় চালাবেন না—আগে remote/local migration history reconcile করে schema diff যাচাই করতে হবে। Existing user/account/data মুছে বা reset করে migration history ঠিক করার চেষ্টা করবেন না।

## 3. প্রথম Admin

Signup করার পর নিজের email দিয়ে প্রথম active Admin নির্ধারণ করুন (একবারই):

```sql
update public.mess_profiles
set role = 'admin', status = 'active'
where lower(email) = lower('YOUR_ADMIN_EMAIL');
```

পরবর্তী account signup করলে profile default-এ `pending` থাকে। Active Admin app-এর Admin/User section থেকে account status/role পরিচালনা করতে পারবেন। Last active Admin demote/disable/delete করার চেষ্টা database trigger block ও audit করে।

## 4. App connect ও account setup

1. Live PWA খুলুন: https://sh4mim404.github.io/MessManager/
2. Online Sync setup-এ Project URL ও Publishable/anon key দিন।
3. Email/password দিয়ে signup করুন; প্রয়োজন হলে email confirm করুন।
4. Name ও phone সম্পূর্ণ করুন। Admin account Active করার পর হিসাব ব্যবহার করা যাবে।
5. Admin User-এর জন্য প্রয়োজনীয় permission explicit grant করবেন। অনুপস্থিত/false permission default-deny।
6. Backup Restore grantable User permission নয়; এটি কেবল active Admin-এর কাজ।

## 5. বর্তমান permission ও data model

- ১৮টি grantable permission: dashboard, member, meal, deposit, expense, report, backup export ও settings।
- Backup Restore Admin-only।
- নতুন User-created ledger rows-এ owner ID থাকে; User নিজের তৈরি row edit/delete করতে পারে। Owner ID-বিহীন পুরোনো record Admin-only।
- Server RPC read/write permission যাচাই করে; RLS raw state access সীমাবদ্ধ করে।
- Signup account স্বয়ংক্রিয়ভাবে mess member তৈরি করে না; existing member-এর account link explicit হতে হবে।
- বর্তমান database-এ একটিমাত্র shared `mess_state` row। Multi-Mess/tenant isolation এবং fully relational ledger tables এখনো নেই।

## 6. Offline, backup ও audit

- Offline app shell cache হয়; Supabase API/Auth/Storage/Realtime data cache হয় না।
- Pending offline changes per-account snapshot হিসেবে device-এ থাকে এবং network ফিরলে automatic retry/merge হয়। Revision conflict-এর safe baseline না থাকলে app data overwrite না করে pending snapshot ধরে রাখে।
- JSON Backup export করুন এবং device-এর বাইরে নিরাপদ স্থানে রাখুন। Restore preview ও local pre-restore safety snapshot আছে; safety snapshot একই device-এ থাকে।
- Backup file limit ২০ MB; version/date/record IDs/amounts validate হয়। মেসের নাম ভিন্ন হলে সতর্কতা আসে, কিন্তু cryptographic checksum বা immutable mess ID নেই।
- Database Audit Log append-only; active Admin-রা দেখতে পারেন। Legacy local JSON history আলাদা এবং immutable database audit log-এর বিকল্প নয়।
- `profile-images` bucket public-read; এতে কেবল public profile photo রাখুন।

## 7. Local validation

Node.js 24+ দিয়ে:

```sh
npm ci
npm test
npm run build:plugins
```

GitHub Actions validation ও dependency audit চালায়। Android workflow platform validation করে, APK build/upload করে না।
