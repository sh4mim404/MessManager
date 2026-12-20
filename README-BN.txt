# Mess Manager — Android project

## Included
- Original Mess Manager interface and calculations retained.
- Automatic local save after every render/update using this phone's WebView localStorage.
- Loads saved data when the app is reopened.
- JSON Backup and Restore.
- CSV export (Excel-compatible, UTF-8 BOM).
- Print / Save as PDF.
- Existing member statement and WhatsApp sharing functions retained.
- Offline PWA shell cache.

## Important data-safety note
Data is stored locally on this device, not in a cloud account. It remains after closing/reopening the app, but can be lost if the app is uninstalled, app storage is cleared, or the device is reset. Use Backup regularly and keep the JSON file somewhere safe. Restore replaces the current dataset after confirmation.

## Build the Android APK
1. Install Node.js LTS and Android Studio (with Android SDK).
2. In this folder run: `npm install`
3. Run: `npx cap add android`
4. Run: `npm run sync`
5. Run: `npm run open:android`
6. In Android Studio choose Build > Build Bundle(s) / APK(s) > Build APK(s).
   Debug APK is usually generated at `android/app/build/outputs/apk/debug/app-debug.apk`.

This workspace does not contain Android SDK/Gradle build tools, so an APK has not been compiled here. The Android wrapper project is prepared for building in Android Studio.

## Install without Android Studio (PWA)
Host the `www` folder over HTTPS, open its URL in Chrome on Android, then choose
Install app / Add to Home screen. Service worker caching enables the app shell offline.

বিকল্প পদ্ধতি: GitHub থেকে APK তৈরি (Android Studio ছাড়াই)
1. ZIP Extract করে পুরো MessManager-Android-Project ফোল্ডারটি নিজের GitHub repository-তে Upload করুন।
2. GitHub repository খুলে Actions tab-এ যান।
3. বাম পাশ থেকে “Build Mess Manager APK” নির্বাচন করুন।
4. “Run workflow” চাপুন। Build শেষ হলে workflow run-এর নিচে “Mess-Manager-APK” নামে Artifact পাবেন।
5. Artifact ZIP ডাউনলোড করে Extract করলে app-debug.apk পাবেন। Android ফোনে APK ইনস্টল করার আগে প্রয়োজন হলে “Install unknown apps” অনুমতি দিন।

এটি Debug APK; Play Store release/signing-এর জন্য আলাদা release keystore প্রয়োজন।
