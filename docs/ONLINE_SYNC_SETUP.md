# Mess Manager Online Sync setup

এই সংস্করণে একটি মেসের জন্য Supabase Auth, Admin/User role, shared JSON state এবং Realtime refresh যোগ করা হয়েছে। Supabase project তৈরি ও SQL চালানো না হলে Online Sync সক্রিয় হবে না; Local হিসাব আগের মতো চলবে।

## 1. Supabase project তৈরি
1. https://supabase.com/dashboard এ একটি project তৈরি করুন।
2. Project Settings → API থেকে **Project URL** এবং **Publishable key** (পুরোনো project হলে anon/public key) নিন।
3. কখনোই `service_role` বা secret key Android APK, browser বা chat-এ দেবেন না।

## 2. Database schema চালান
1. Supabase Dashboard → SQL Editor → New query খুলুন।
2. এই repository-র `supabase/migrations/202612210001_mess_admin_user_sync.sql` ফাইলের সম্পূর্ণ SQL paste করে Run করুন।
3. SQL-এ RLS policy তৈরি হয়: শুধু active সদস্যরা shared হিসাব পড়তে পারে; কেবল active Admin shared হিসাব পরিবর্তন করতে পারে।

## 3. প্রথম Admin তৈরি
1. নতুন APK/ওয়েব অ্যাপ খুলে Settings → Admin/User ও Online Sync অংশে Project URL এবং Publishable/anon key দিন।
2. নতুন অ্যাকাউন্ট তৈরি করে আপনার Admin email দিয়ে signup করুন।
3. Supabase Auth-এ email confirmation চালু থাকলে ইমেইল confirm করুন।
4. SQL Editor-এ নিচের query চালান; নিজের ইমেইল বসাবেন:

```sql
update public.mess_profiles
set role = 'admin', status = 'active'
where lower(email) = lower('YOUR_ADMIN_EMAIL');
```

5. অ্যাপে Login করুন। Admin panel থেকে অন্য নিবন্ধিত account-কে Active করে Admin বা User role দিতে পারবেন।

## 4. পুরোনো Local হিসাব Online-এ নেওয়া
প্রথম Admin ডিভাইসে আগে Settings → Backup থেকে JSON backup নিন। এরপর Online Login করে **এই ডিভাইসের হিসাব Online-এ Import** চাপুন। Import করলে shared cloud state এই ডিভাইসের হিসাব দিয়ে প্রতিস্থাপিত হবে। আগে অন্য ডিভাইস থেকে cloud data থাকলে import করবেন না।

## Role ও Sync নিয়ম
- Admin: বর্তমান অ্যাপের সব হিসাব পরিবর্তন করতে পারে; পরিবর্তন shared cloud state-এ sync হয়।
- User: shared হিসাব দেখতে পারে; app UI read-only এবং database policy-ও User write block করে।
- নতুন signup: default Pending; Admin approve না করা পর্যন্ত shared data দেখা যাবে না।
- Offline: local state device-এ থাকে; reconnect হলে Admin-এর local পরিবর্তন sync করার চেষ্টা হয়। একই সময়ে দুই Admin edit করলে revision conflict দেখানো হয়; সর্বশেষ cloud data reload করে তারপর সিদ্ধান্ত নিতে হবে।
- এক মেস: এই schema একটি shared `mess_state` row ব্যবহার করে; multi-mess/tenant support এতে নেই।

## নিরাপত্তা ও সীমাবদ্ধতা
- Browser/APK-তে শুধু Publishable/anon key রাখা যাবে; নিরাপত্তা RLS policy-র ওপর নির্ভর করে।
- User role আপাতত read-only। User-কে নিজের মিল/জমা যোগের permission দিতে চাইলে পরের ধাপে row-level event tables ও আরও granular RLS যোগ করতে হবে।
- Admin account-এর নিরাপত্তার জন্য শক্তিশালী password ও email verification ব্যবহার করুন।
