# Multi-Mess App Implementation Proposal (Bangla)

## বর্তমান অবস্থা

- `MULTI_MESS_FEATURE_ENABLED = false` — hard-coded default OFF.
- URL parameter, localStorage, sessionStorage বা profile setting দিয়ে flag চালু করা যায় না।
- Flag OFF থাকলে tenant RPC wrapper কোনো network request করে না; call করলে স্পষ্ট disabled error দেয়।
- বিদ্যমান Single-Mess login, state sync, accounting, Permission Matrix, Audit Log, offline queue ও backup flow অপরিবর্তিত।
- এই PR কেবল proposal branch; merge বা production enablement নয়।

## App client boundary

`window.MessMultiMess` হলো feature-gated facade। এটি `window.MessCloud`-এর tenant RPC wrappers ব্যবহার করে:

- Active membership তালিকা
- Tenant state read/write (revision সহ)
- নতুন mess তৈরি
- Invitation create/accept এবং membership revoke
- Tenant backup export/restore
- Tenant-specific offline operation enqueue ও reconnect reconciliation

প্রতিটি RPC wrapper নিজেই `window.MessMultiMess.isEnabled()` যাচাই করে। UI বা অন্য module সরাসরি wrapper ডাকলেও disabled gate bypass করতে পারবে না।

## পরবর্তী app wiring (flag এখনো OFF থাকবে)

1. Login-এর পর active membership list দেখানো এবং একাধিক mess থাকলে explicit selection।
2. Selected `mess_id`-কে authenticated session scope-এ রাখা; user-supplied role/owner/revision বিশ্বাস না করা।
3. সব ledger read/write tenant RPC দিয়ে করা; legacy Single-Mess sync path flag OFF অবস্থায় অপরিবর্তিত রাখা।
4. Invitation accept/revoke, Admin/User permission UI এবং last-Admin protection error handling।
5. Tenant-scoped offline queue key ও deterministic conflict UI।
6. Backup/restore-এ selected tenant identity এবং checksum যাচাই।

## Release boundary

এই proposal-এ কোনো production migration, feature enablement, data backfill, account change বা mobile package build নেই। PR #81-এর local isolated SQL tests সফল হলেও production rollout বা migration-এর অনুমতি বোঝায় না। Feature flag চালু, production migration, বা Single-Mess flow পরিবর্তনের আগে আলাদা explicit approval আবশ্যক।
