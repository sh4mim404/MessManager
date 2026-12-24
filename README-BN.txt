# Mess Manager — PWA ও ঐচ্ছিক Android wrapper

বাংলা-ভিত্তিক এক-মেস হিসাব ব্যবস্থাপনা অ্যাপ। এটি GitHub Pages-এ PWA হিসেবে চলে; চাইলে একই web app Capacitor Android wrapper-এ চালানো যায়।

## বর্তমান সুবিধা

- সদস্য, মিল, জমা, খরচ, মাসিক হিসাব ও সদস্যভিত্তিক ব্যালেন্সের তাৎক্ষণিক recalculation।
- Supabase email/password authentication, profile ও Admin/User account lifecycle।
- ১৮টি grantable per-user permission; Backup Restore কেবল সক্রিয় Admin-এর জন্য।
- Database/RLS-এ permission enforcement, record ownership ও last-active-Admin protection।
- Append-only database Audit Log; profile, permission ও account lifecycle event-ও Admin-এর জন্য দৃশ্যমান।
- Local persistence, offline app shell এবং account-scoped pending sync snapshot; reconnect/focus-এ automatic sync retry।
- JSON backup/restore preview, restore-এর আগে local safety snapshot, CSV/PDF export।
- Profile photo, native share এবং Android Save As backup flow।
- Light/dark/system theme ও responsive mobile UI।

## ডেটা ও Offline আচরণ

- বর্তমান cloud data model একটি মেসের জন্য একটি shared `mess_state` JSON row ব্যবহার করে; Multi-Mess tenant isolation এখনো বাস্তবায়িত হয়নি।
- ডিভাইসের local state browser storage-এ থাকে। Supabase online sync সক্রিয় থাকলে shared state-এ sync হয়।
- Service Worker শুধু app shell/static assets এবং Supabase JavaScript library cache করে। Supabase Auth/API/Storage/Realtime response cache করে না।
- Offline change account-scoped pending snapshot হিসেবে IndexedDB-তে রাখা হয়; IndexedDB ব্যর্থ হলে localStorage fallback আছে। Network ফিরলে automatic retry/merge হয়। Revision conflict-এর নিরাপদ baseline না থাকলে queued data overwrite না করে রাখা হয়।
- Service Worker cache cleanup কেবল `mess-manager-shell-*` namespace-এর পুরোনো cache মুছে; একই origin-এর অন্য app cache অক্ষত রাখে।
- PWA cache কোনো data backup নয়। JSON backup আলাদা করে export করে ফোনের বাইরে নিরাপদ স্থানে রাখুন।

## Backup সীমা

- JSON backup version 1 এবং pre-restore safety snapshot version 2 গ্রহণ করা হয়।
- Restore-এর আগে record/amount/date validation ও বর্তমান বনাম backup-এর summary দেখানো হয়; restore file সর্বোচ্চ ২০ MB।
- Restore-এর আগে safety snapshot একই ডিভাইসে রাখা হয়। এটি cloud backup নয়।
- বর্তমান backup format-এ cryptographic checksum বা immutable mess identity নেই; restore preview-তে মেসের নাম আলাদা হলে সতর্কতা দেখায়। গুরুত্বপূর্ণ restore-এর আগে backup file আলাদাভাবে যাচাই করুন।

## PWA install

1. HTTPS-এ [Live Mess Manager](https://sh4mim404.github.io/MessManager/) খুলুন।
2. Android Chrome menu থেকে **Install app / Add to Home screen** নির্বাচন করুন।
3. প্রথমবার online অবস্থায় app shell cache হতে দিন। পরে cached interface offline-এ খোলা যাবে।

## Development ও validation

প্রয়োজন: Node.js 24 বা newer।

```sh
npm ci
npm test
npm run build:plugins
```

- `npm test` static, security, accounting, permission, backup, offline, CSP ও app-module regression checks চালায়।
- GitHub Actions Node 24-এ validation, dependency audits এবং browser bundle build চালায়।
- Production ও full dependency audit উভয়ই ০ vulnerability হতে হবে।
- Android workflow কেবল platform setup validate করে; এটি APK compile বা artifact upload করে না।

## ঐচ্ছিক Android wrapper (ম্যানুয়াল build)

```sh
npx cap add android       # Android platform আগে না থাকলে একবার
npm run build:plugins
npx cap sync android
npm run open:android
```

Android Studio থেকে APK build করতে হবে। এই repository-র GitHub Actions workflow APK build করে না। এই task-এ কোনো APK build করা হয়নি।

## Security

- Browser/PWA/APK-তে শুধু Supabase publishable key ব্যবহার করুন। কখনো service-role/secret key প্রকাশ করবেন না।
- Profile image bucket public-read; তাই এখানে কেবল public profile photo রাখুন। Upload/update path user-scoped এবং image type/size সীমাবদ্ধ।
- CSP-তে `unsafe-inline` অনুমোদিত নয়; workflow action full SHA-pinned এবং permissions least-privilege।
- বর্তমান app single-mess scope-এর। Multi-Mess/tenant-scoped relational migration আলাদা design, migration এবং isolated test পরিকল্পনা ছাড়া production-এ প্রয়োগ করা যাবে না।

আরও বিস্তারিত: [Online Sync setup](docs/ONLINE_SYNC_SETUP.md) এবং [Development roadmap](docs/DEVELOPMENT_ROADMAP_BN.md)।
