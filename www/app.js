      "use strict";
/*
 * Multi-Mess application gate.
 * Deliberately hard-disabled in this proposal branch. There is no URL,
 * localStorage, profile, or server-side switch that can enable it.
 */
var MULTI_MESS_FEATURE_ENABLED = false;
var MULTI_MESS_DISABLED_MESSAGE = "Multi-Mess এখনো সক্রিয় নয়। Single-Mess-ই বর্তমান ব্যবহারের জন্য নির্ধারিত।";

function multiMessAssertEnabled() {
  if (MULTI_MESS_FEATURE_ENABLED !== true) {
    throw new Error(MULTI_MESS_DISABLED_MESSAGE);
  }
  if (!window.MessCloud) throw new Error("Cloud client is not ready");
}

window.MessMultiMess = Object.freeze({
  isEnabled: function () {
    return MULTI_MESS_FEATURE_ENABLED === true;
  },
  assertEnabled: multiMessAssertEnabled,
  listMemberships: async function () {
    multiMessAssertEnabled();
    return window.MessCloud.listMyMessMemberships();
  },
  getTenantState: async function (messId) {
    multiMessAssertEnabled();
    return window.MessCloud.getTenantState(messId);
  },
  pushTenantState: async function (messId, data, revision) {
    multiMessAssertEnabled();
    return window.MessCloud.pushTenantState(messId, data, revision);
  },
  createTenant: async function (name) {
    multiMessAssertEnabled();
    return window.MessCloud.createTenant(name);
  },
  inviteMember: async function (messId, email, role, permissions) {
    multiMessAssertEnabled();
    return window.MessCloud.inviteTenantMember(messId, email, role, permissions);
  },
  acceptInvite: async function (token) {
    multiMessAssertEnabled();
    return window.MessCloud.acceptTenantInvite(token);
  },
  revokeMembership: async function (messId, userId) {
    multiMessAssertEnabled();
    return window.MessCloud.revokeTenantMembership(messId, userId);
  },
  exportBackup: async function (messId) {
    multiMessAssertEnabled();
    return window.MessCloud.exportTenantBackup(messId);
  },
  restoreBackup: async function (messId, backup, expectedRevision) {
    multiMessAssertEnabled();
    return window.MessCloud.restoreTenantBackup(messId, backup, expectedRevision);
  },
  enqueueOperation: async function (messId, operationId, baseRevision, payload) {
    multiMessAssertEnabled();
    return window.MessCloud.enqueueTenantOperation(messId, operationId, baseRevision, payload);
  },
  reconcileQueue: async function (messId) {
    multiMessAssertEnabled();
    return window.MessCloud.reconcileTenantQueue(messId);
  }
});
      var CATEGORIES = ["বাজার", "বুয়ার বেতন", "বাসা ভাড়া", "গ্যাস বিল", "বিদ্যুৎ বিল", "পানি বিল", "অন্যান্য"];
      var FIXED = { "বুয়ার বেতন": 1, "বাসা ভাড়া": 1, "গ্যাস বিল": 1, "বিদ্যুৎ বিল": 1, "পানি বিল": 1 };
      var CREDIT = "তৈরি করেছেন: সাঈদ হাসান";
      var CREDIT_URL = "https://facebook.com/sh4mim.official";
      var MONTHS = ["জানুয়ারি","ফেব্রুয়ারি","মার্চ","এপ্রিল","মে","জুন","জুলাই","আগস্ট","সেপ্টেম্বর","অক্টোবর","নভেম্বর","ডিসেম্বর"];
      var TABS = [
        { id: "home", label: "হিসাব", icon: "🧾" },
        { id: "meals", label: "মিল", icon: "🍛" },
        { id: "expense", label: "খরচ", icon: "🛒" },
        { id: "deposit", label: "জমা", icon: "💰" },
        { id: "members", label: "সদস্য", icon: "👥" },
        { id: "settings", label: "সেটিংস", icon: "⚙️" }
      ];

      /* সব ডেটা শুধু এই পেজের মেমোরিতে — রিলোডে মুছে যাবে */
      var S = {
        tab: "home",
        month: todayStr().slice(0, 7),
        profileId: null,
        members: [], deposits: [], expenses: [], meals: [], dashboardSummary: null,
        preparerName: "",
        nextId: 1, history: [], auditLog: [], auditLogCursor: null, auditLogLoading: false, auditLogError: '', auditLogHasMore: false, settings: { theme:"system", messName:"মেস ম্যানেজার", monthStartDay:1, backupReminderDays:7, lastBackupAt:null }
      };
      var ui = {
        editingExpenseId: null, editingDepositId: null, editingMemberId: null, confirmDeleteId: null,
        mealDate: null, newMemberPhoto: null, editMemberPhotoTouched: false,
        formError: "", bulkError: ""
      };
      var toastTimer = null;
      var preparedStatement = null; /* {key, file, url} */
      var cloudSessionRestoring = true;

      function todayStr() {
        var d = new Date();
        return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
      }
      function pad(n) { return String(n).padStart(2, "0"); }
      function bn(n, digits) {
        digits = digits || 0;
        return n.toLocaleString("en-IN", { minimumFractionDigits: digits, maximumFractionDigits: digits })
          .replace(/[0-9]/g, function (d) { return "০১২৩৪৫৬৭৮৯"[Number(d)]; });
      }
      function taka(n) {
        var v = Math.round(Math.abs(n) * 100) / 100;
        return (n < 0 && v > 0 ? "−" : "") + "৳" + bn(v, v % 1 ? 2 : 0);
      }
      function num(n) { return bn(n, n % 1 ? 1 : 0); }
      function monthLabel(month) {
        var p = month.split("-").map(Number);
        return MONTHS[p[1] - 1] + " " + String(p[0]).replace(/[0-9]/g, function (d) { return "০১২৩৪৫৬৭৮৯"[Number(d)]; });
      }
      function dateLabel(date) {
        var p = date.split("-").map(Number);
        return bn(p[2]) + " " + MONTHS[p[1] - 1];
      }
      function esc(s) {
        return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
          return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
        });
      }
      function r2(n) { return Math.round(n * 100) / 100; }
      function $(id) { return document.getElementById(id); }
      function memberById(id) { return S.members.find(function (m) { return m.id === id; }) || null; }

      /* ---------- হিসাব ---------- */
      function compute(month) {
        var deps = S.deposits.filter(function (d) { return d.date.indexOf(month + "-") === 0; })
          .slice().sort(function (a, b) { return b.date.localeCompare(a.date) || b.id - a.id; });
        var exps = S.expenses.filter(function (e) { return e.date.indexOf(month + "-") === 0; })
          .slice().sort(function (a, b) { return b.date.localeCompare(a.date) || b.id - a.id; });
        var mls = S.meals.filter(function (m) { return m.date.indexOf(month + "-") === 0; });
        var totalExpense = exps.reduce(function (s, e) { return s + e.amount; }, 0);
        var memberPaid = exps.filter(function (e) { return e.paidBy != null; })
          .reduce(function (s, e) { return s + e.amount; }, 0);
        var totalDeposit = deps.reduce(function (s, d) { return s + d.amount; }, 0) + memberPaid;
        var totalMeals = mls.reduce(function (s, m) { return s + m.count; }, 0);
        var fixedTotal = exps.filter(function (e) { return FIXED[e.category]; })
          .reduce(function (s, e) { return s + e.amount; }, 0);
        var mealExpenseTotal = totalExpense - fixedTotal;
        var mealRate = totalMeals > 0 ? mealExpenseTotal / totalMeals : 0;
        var active = S.members.filter(function (m) { return m.active; });
        var splitList = active.length > 0 ? active : S.members;
        var splitIds = {};
        splitList.forEach(function (m) { splitIds[m.id] = 1; });
        var fixedSharePerMember = splitList.length > 0 ? fixedTotal / splitList.length : 0;
        var members = S.members.map(function (m) {
          var expensePaid = exps.filter(function (e) { return e.paidBy === m.id; })
            .reduce(function (s, e) { return s + e.amount; }, 0);
          var depositCash = deps.filter(function (d) { return d.memberId === m.id; })
            .reduce(function (s, d) { return s + d.amount; }, 0);
          var deposit = depositCash + expensePaid;
          var meals = mls.filter(function (x) { return x.memberId === m.id; })
            .reduce(function (s, x) { return s + x.count; }, 0);
          var mealCost = meals * mealRate;
          var fixedShare = splitIds[m.id] ? fixedSharePerMember : 0;
          return {
            id: m.id, name: m.name, phone: m.phone, photo: m.photo, active: m.active,
            deposit: r2(deposit), depositCash: r2(depositCash), expensePaid: r2(expensePaid),
            meals: meals, mealCost: r2(mealCost), fixedShare: r2(fixedShare),
            balance: r2(deposit - mealCost - fixedShare)
          };
        });
        return {
          members: members, deposits: deps, expenses: exps, meals: mls,
          totalDeposit: r2(totalDeposit), totalExpense: r2(totalExpense), totalMeals: totalMeals,
          mealRate: mealRate, cashInHand: r2(totalDeposit - totalExpense),
          fixedTotal: r2(fixedTotal), mealExpenseTotal: r2(mealExpenseTotal),
          fixedSharePerMember: r2(fixedSharePerMember), splitCount: splitList.length
        };
      }

      function profileData(memberId, month) {
        var data = compute(month);
        var me = data.members.find(function (m) { return m.id === memberId; }) || null;
        var monthSet = {};
        monthSet[month] = 1;
        S.deposits.forEach(function (d) { if (d.memberId === memberId) monthSet[d.date.slice(0, 7)] = 1; });
        S.expenses.forEach(function (e) { if (e.paidBy === memberId) monthSet[e.date.slice(0, 7)] = 1; });
        S.meals.forEach(function (m) { if (m.memberId === memberId) monthSet[m.date.slice(0, 7)] = 1; });
        var months = Object.keys(monthSet).sort().reverse().map(function (mo) {
          var d = compute(mo);
          var mm = d.members.find(function (x) { return x.id === memberId; });
          return { month: mo, meals: mm.meals, deposit: mm.deposit, expensePaid: mm.expensePaid,
            mealCost: mm.mealCost, fixedShare: mm.fixedShare, balance: mm.balance };
        });
        return {
          member: me, month: month, mealRate: data.mealRate,
          deposits: data.deposits.filter(function (d) { return d.memberId === memberId; }),
          expensesPaid: data.expenses.filter(function (e) { return e.paidBy === memberId; }),
          dailyMeals: data.meals.filter(function (m) { return m.memberId === memberId; })
            .slice().sort(function (a, b) { return a.date.localeCompare(b.date); }),
          months: months
        };
      }

      /* ---------- টোস্ট ---------- */
      function showToast(text) {
        $("toast-slot").innerHTML =
          '<div class="toast" role="status"><p>' + esc(text) + '</p>' +
          '<button aria-label="নোটিফিকেশন বন্ধ করুন" data-mm-action="hideToast">✕</button></div>';
        clearTimeout(toastTimer);
        toastTimer = setTimeout(hideToast, 3500);
      }
      function hideToast() { $("toast-slot").innerHTML = ""; clearTimeout(toastTimer); }

      /* ---------- সাধারণ অংশ ---------- */
      function avatarHtml(m, cls) {
        if (m.photo) return '<img class="avatar ' + (cls || "") + '" src="' + esc(m.photo) + '" alt="' + esc(m.name) + '-এর ছবি" />';
        return '<span class="avatar ' + (cls || "") + '" aria-hidden="true">' + esc(m.name.slice(0, 1)) + "</span>";
      }
      function emptyHtml(text) { return '<p class="card empty">' + esc(text) + "</p>"; }
      function defaultDate() { return todayStr().indexOf(S.month) === 0 ? todayStr() : S.month + "-01"; }


      /* ---------- স্থায়ী ডেটা সংরক্ষণ ---------- */
      var STORAGE_KEY = "mess-manager-data-v1";
      var localStateLoadFailed = false;
      var localStateSaveFailed = false;
      function cloneData(value) { return value == null ? value : JSON.parse(JSON.stringify(value)); }
      function logHistory(action, type, before, after, label) {
        S.history = Array.isArray(S.history) ? S.history : [];
        S.history.unshift({ id:S.nextId++, at:new Date().toISOString(), action:action, type:type, label:label || "", before:cloneData(before), after:cloneData(after) });
        if (S.history.length > 500) S.history.length = 500;
      }
      function saveState() {
        if (localStateLoadFailed) {
          var recoveryStatus = document.getElementById("save-status");
          if (recoveryStatus) recoveryStatus.textContent = "⚠️ আগের ডেটা পড়া যায়নি—স্বয়ংক্রিয় সংরক্ষণ বন্ধ";
          return false;
        }
        try {
          var payload = {
            version: 1, savedAt: new Date().toISOString(),
            state: { month:S.month, members:S.members, deposits:S.deposits,
              expenses:S.expenses, meals:S.meals, preparerName:S.preparerName, nextId:S.nextId, history:S.history, settings:S.settings }
          };
          localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
          localStateSaveFailed = false;
        } catch (e) {
          localStateSaveFailed = true;
          var status = document.getElementById("save-status");
          if (status) status.textContent = "⚠️ সংরক্ষণ হয়নি—ব্যাকআপ নিন";
          console.error("Save failed", e);
          return false;
        }
        try { scheduleCloudSync(); }
        catch (syncError) { console.error("Cloud sync scheduling failed after local save", syncError); }
        return true;
      }
      function loadState() {
        var raw = null;
        try {
          raw = localStorage.getItem(STORAGE_KEY);
          if (raw === null) return;
          var payload = JSON.parse(raw);
          var d = payload && payload.state;
          if (!d || !Array.isArray(d.members) || !Array.isArray(d.meals) ||
              !Array.isArray(d.expenses) || !Array.isArray(d.deposits))
            throw new Error("Saved data structure is invalid");
          S.month = d.month || S.month;
          S.members = d.members; S.deposits = d.deposits;
          S.expenses = d.expenses; S.meals = d.meals;
          S.preparerName = d.preparerName || "";
          S.nextId = Number(d.nextId) || 1;
          S.history = Array.isArray(d.history) ? d.history : [];
          S.settings = Object.assign({ theme:"system", messName:"মেস ম্যানেজার", monthStartDay:1, backupReminderDays:7, lastBackupAt:null }, d.settings || {});
        } catch(e) {
          localStateLoadFailed = true;
          // Keep a second untouched copy before any later cloud restore or
          // explicit backup restore is allowed to replace the primary key.
          try {
            if (raw !== null && localStorage.getItem(STORAGE_KEY + "-corrupt-recovery") === null)
              localStorage.setItem(STORAGE_KEY + "-corrupt-recovery", raw);
          } catch(copyError) { console.error("Corrupt local data recovery copy failed", copyError); }
          console.error("Saved data could not be loaded; automatic overwrite is blocked", e);
        }
      }
      function validateBackupPayload(payload) {
        var d = payload && payload.state;
        var plainObject = function(value) { return !!value && typeof value === "object" && !Array.isArray(value); };
        var validNumber = function(value) { return value !== null && value !== "" && Number.isFinite(Number(value)); };
        var validDate = function(value) { if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false; var parsed = new Date(value + "T00:00:00Z"); return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value; };
        if (!plainObject(payload) || payload.app !== "Mess Manager" || !plainObject(d) ||
            !Array.isArray(d.members) || !Array.isArray(d.deposits) ||
            !Array.isArray(d.expenses) || !Array.isArray(d.meals))
          throw new Error("ফাইলের কাঠামো সঠিক নয়");
        // Version 1 is the public backup format; version 2 is used for the
        // automatic pre-restore safety snapshot. Reject unknown future formats.
        if (payload.version != null && payload.version !== 1 && payload.version !== 2)
          throw new Error("এই ব্যাকআপ সংস্করণটি সমর্থিত নয়");
        if (payload.exportedAt != null &&
            (typeof payload.exportedAt !== "string" || !Number.isFinite(Date.parse(payload.exportedAt))))
          throw new Error("ব্যাকআপ তৈরির সময় সঠিক নয়");
        function validateRecordIds(list, label) {
          var seen = Object.create(null);
          list.forEach(function(item) {
            if (item.id == null) return; // Keep compatibility with legacy records without IDs.
            var id = Number(item.id);
            if (!Number.isInteger(id) || id < 1)
              throw new Error(label + " রেকর্ড নম্বর সঠিক নয়");
            var key = String(id);
            if (seen[key]) throw new Error(label + " তালিকায় একই রেকর্ড নম্বর একাধিকবার আছে");
            seen[key] = true;
          });
        }
        validateRecordIds(d.members, "সদস্য");
        validateRecordIds(d.deposits, "জমা");
        validateRecordIds(d.expenses, "খরচ");
        validateRecordIds(d.meals, "মিল");
        if (d.members.some(function(x) { return !plainObject(x) || !validNumber(x.id) || typeof x.name !== "string"; }) ||
            d.deposits.some(function(x) { return !plainObject(x) || !validNumber(x.amount) || !validDate(x.date); }) ||
            d.expenses.some(function(x) { return !plainObject(x) || !validNumber(x.amount) || !validDate(x.date); }) ||
            d.meals.some(function(x) { return !plainObject(x) || !validNumber(x.count) || !validDate(x.date); }))
          throw new Error("কিছু রেকর্ডের তথ্য সঠিক নয়");
        if (d.history != null && !Array.isArray(d.history))
          throw new Error("ইতিহাসের তথ্য সঠিক নয়");
        if (d.settings != null && !plainObject(d.settings))
          throw new Error("সেটিংসের তথ্য সঠিক নয়");
        if (d.nextId != null && (!validNumber(d.nextId) || !Number.isInteger(Number(d.nextId)) || Number(d.nextId) < 1))
          throw new Error("পরবর্তী রেকর্ড নম্বর সঠিক নয়");
        if (d.preparerName != null && typeof d.preparerName !== "string")
          throw new Error("মিল প্রস্তুতকারীর নাম সঠিক নয়");
        return d;
      }
      function backupRestorePreviewText(d, payload, sourceLabel) {
        var number = function(value) { return Number(value || 0).toLocaleString("bn-BD"); };
        var current = { members:S.members.length, deposits:S.deposits.length, expenses:S.expenses.length, meals:S.meals.length,
          depositTotal:S.deposits.reduce(function(sum,x){return sum+(Number(x.amount)||0);},0),
          expenseTotal:S.expenses.reduce(function(sum,x){return sum+(Number(x.amount)||0);},0) };
        var incoming = { members:d.members.length, deposits:d.deposits.length, expenses:d.expenses.length, meals:d.meals.length,
          depositTotal:d.deposits.reduce(function(sum,x){return sum+(Number(x.amount)||0);},0),
          expenseTotal:d.expenses.reduce(function(sum,x){return sum+(Number(x.amount)||0);},0) };
        var dates=d.meals.concat(d.deposits,d.expenses).map(function(x){return x.date;}).filter(function(x){return typeof x==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(x);}).sort();
        var backupMess=d.settings&&typeof d.settings.messName==="string"?d.settings.messName:"";
        var currentMess=S.settings&&typeof S.settings.messName==="string"?S.settings.messName:"";
        var identityWarning=backupMess&&currentMess&&backupMess.trim()!==currentMess.trim()
          ? "\n⚠️ সতর্কতা: ব্যাকআপের মেসের নাম বর্তমান মেসের নামের সঙ্গে মিলছে না। সঠিক মেসের ব্যাকআপ নিশ্চিত করুন।" : "";
        return sourceLabel+" — পুনরুদ্ধারের আগে পর্যালোচনা\n"+
          "ব্যাকআপ: "+(payload.exportedAt?new Date(payload.exportedAt).toLocaleString("bn-BD"):"তারিখ উল্লেখ নেই")+" | সংস্করণ: "+(payload.version||"পুরোনো")+
          "\nমেস: "+(backupMess||"উল্লেখ নেই")+" | হিসাবের মাস: "+(d.month||"উল্লেখ নেই")+
          "\n\nবর্তমান → ব্যাকআপ\nসদস্য: "+number(current.members)+" → "+number(incoming.members)+
          "\nজমা: "+number(current.deposits)+" → "+number(incoming.deposits)+" (মোট "+number(current.depositTotal)+" → "+number(incoming.depositTotal)+")"+
          "\nখরচ: "+number(current.expenses)+" → "+number(incoming.expenses)+" (মোট "+number(current.expenseTotal)+" → "+number(incoming.expenseTotal)+")"+
          "\nমিল: "+number(current.meals)+" → "+number(incoming.meals)+
          (dates.length?"\nরেকর্ডের তারিখ: "+dates[0]+" থেকে "+dates[dates.length-1]:"\nরেকর্ডের তারিখ: নেই")+
          identityWarning+
          "\n\nচালিয়ে গেলে বর্তমান হিসাব ব্যাকআপের তথ্য দিয়ে প্রতিস্থাপিত হবে। আগে বর্তমান তথ্যের নিরাপত্তা কপি রাখা হবে।\nপুনরুদ্ধার করবেন?";
      }
      function backupData() {
        if(!cloudRequirePermission("backup_export"))return;
        saveState();
        var payload = { app:"Mess Manager", version:1, exportedAt:new Date().toISOString(),
          state:{ month:S.month, members:S.members, deposits:S.deposits, expenses:S.expenses,
            meals:S.meals, preparerName:S.preparerName, nextId:S.nextId, history:S.history || [], settings:S.settings } };
        var blob = new Blob([JSON.stringify(payload,null,2)],{type:"application/json;charset=utf-8"});
        var filename = "মেস-ব্যাকআপ-"+todayStr()+".json";
        if (window.MessNativeShare && window.Capacitor && window.Capacitor.isNativePlatform()) {
          window.MessNativeShare.saveBackup(blob, filename).then(function () {
            showToast("শেয়ার মেনু থেকে Drive বা পছন্দের অ্যাপ নির্বাচন করুন");
          }).catch(function (e) { console.error("Backup share failed",e); showToast("শেয়ার মেনু খোলা যায়নি। ফোনে ব্যাকআপ সংরক্ষণ অপশনটি ব্যবহার করুন।"); });
        } else { downloadBlob(blob, filename); S.settings.lastBackupAt=new Date().toISOString(); saveState(); showToast("ব্যাকআপ ফাইল তৈরি হয়েছে ✓"); }
      }
      function restoreData(input) {
        if(!cloudRequirePermission("backup_restore")){input.value="";return;}
        var file = input.files && input.files[0]; input.value = "";
        if (!file) return;
        if (file.size > 20 * 1024 * 1024) { alert("ব্যাকআপ ফাইল ২০ এমবির বেশি। ছোট ফাইল নির্বাচন করুন।"); return; }
        var reader = new FileReader();
        reader.onerror = function() { alert("ফাইলটি পড়া যায়নি। আবার চেষ্টা করুন।"); };
        reader.onload = function() {
          try {
            var payload = JSON.parse(reader.result);
            var d = validateBackupPayload(payload);
            if (!confirm(backupRestorePreviewText(d, payload, "ব্যাকআপ"))) return;
            var safety = { app:"Mess Manager", version:2, exportedAt:new Date().toISOString(),
              state:{ month:S.month, members:S.members, deposits:S.deposits, expenses:S.expenses,
                meals:S.meals, preparerName:S.preparerName, nextId:S.nextId, history:S.history || [], settings:S.settings } };
            localStorage.setItem(STORAGE_KEY + "-before-restore", JSON.stringify(safety));
            localStateLoadFailed = false;
            S.month=d.month || S.month; S.members=d.members; S.deposits=d.deposits;
            S.expenses=d.expenses; S.meals=d.meals; S.preparerName=d.preparerName || "";
            S.nextId=Number(d.nextId)||1; S.history=Array.isArray(d.history)?d.history:[]; S.settings=Object.assign({},S.settings,d.settings||{});
            logHistory("পুনরুদ্ধার","ব্যাকআপ",null,{exportedAt:payload.exportedAt || null},"ব্যাকআপ থেকে তথ্য পুনরুদ্ধার");
            S.profileId=null; S.tab="home"; saveState(); render(); showToast("তথ্য পুনরুদ্ধার হয়েছে ✓");
          } catch(e) { console.error(e); alert("ব্যাকআপটি সঠিক নয় বা পড়া যাচ্ছে না। " + (e.message || "")); }
        };
        reader.readAsText(file);
      }
      function restoreSafetySnapshot() {
        if(!cloudRequirePermission("backup_restore"))return;
        try {
          var raw = localStorage.getItem(STORAGE_KEY + "-before-restore");
          if (!raw) { showToast("রিস্টোরের আগের কোনো নিরাপত্তা কপি নেই"); return; }
          var payload = JSON.parse(raw), d = validateBackupPayload(payload);
          if (!confirm(backupRestorePreviewText(d, payload, "নিরাপত্তা কপি"))) return;
          localStateLoadFailed = false;
          S.month=d.month || S.month; S.members=d.members; S.deposits=d.deposits;
          S.expenses=d.expenses; S.meals=d.meals; S.preparerName=d.preparerName || "";
          S.nextId=Number(d.nextId)||1; S.history=Array.isArray(d.history)?d.history:[]; S.settings=Object.assign({},S.settings,d.settings||{});
          logHistory("পুনরুদ্ধার","নিরাপত্তা কপি",null,{restoredAt:new Date().toISOString()},"রিস্টোরের আগের তথ্য ফেরত");
          S.profileId=null; S.tab="home"; saveState(); render(); showToast("আগের তথ্য ফিরিয়ে আনা হয়েছে ✓");
        } catch(e) { console.error(e); alert("নিরাপত্তা কপি পড়া যায়নি।"); }
      }
      function exportCSV() {
        if(!cloudRequirePermission("backup_export"))return;
        var rows = [["ধরন","তারিখ","সদস্য/বিবরণ","ক্যাটাগরি","পরিমাণ","মিল"]];
        S.members.forEach(function(m){ rows.push(["সদস্য","",m.name,m.phone||"", "", ""]); });
        S.meals.forEach(function(m){ var who=memberById(m.memberId); rows.push(["মিল",m.date,who?who.name:"", "", "",m.count]); });
        S.deposits.forEach(function(d){ var who=memberById(d.memberId); rows.push(["জমা",d.date,who?who.name:"",d.note||"",d.amount,""]); });
        S.expenses.forEach(function(e){ var who=e.paidBy!=null?memberById(e.paidBy):null; rows.push(["খরচ",e.date,e.title,e.category+" / "+(who?who.name:""),e.amount,""]); });
        var csv="\\uFEFF"+rows.map(function(r){return r.map(function(v){return '"'+String(v==null?"":v).replace(/"/g,'""')+'"';}).join(",");}).join("\\r\\n");
        downloadBlob(new Blob([csv],{type:"text/csv;charset=utf-8"}),"mess-manager-"+S.month+".csv");
        showToast("সারণি ফাইল তৈরি হয়েছে ✓");
      }
      function printReport() { if(!cloudRequirePermission("reports_view"))return; window.print(); }

      function localStateRecoveryNoticeHtml() {
        var notice = "";
        if (localStateLoadFailed)
          notice += '<section class="card stack-sm" role="alert" aria-live="assertive"><h2 class="sec">⚠️ আগের ডিভাইসের হিসাব পড়া যায়নি</h2><p>নিরাপত্তার জন্য পুরোনো সংরক্ষিত ডেটা অক্ষত রাখা হয়েছে এবং Auto-save/Cloud sync সাময়িক বন্ধ আছে। নতুন হিসাব যোগ করবেন না।</p><p>সঠিক JSON Backup Restore করুন, অথবা Online Login করে সার্ভারের হিসাব পুনরুদ্ধার করুন। মূল recovery copy মুছবেন না।</p></section>';
        if (localStateSaveFailed)
          notice += '<section class="card stack-sm" role="alert" aria-live="assertive"><h2 class="sec">⚠️ ডিভাইসে হিসাব সংরক্ষণ হয়নি</h2><p>Browser storage-এ জায়গা বা অনুমতি না থাকায় সর্বশেষ পরিবর্তন সংরক্ষণ করা যায়নি। পেজ বন্ধ/রিফ্রেশ করলে পরিবর্তন হারাতে পারেন। এখনই JSON Backup export করুন এবং storage সমস্যা সমাধান না হওয়া পর্যন্ত app data মুছবেন না।</p></section>';
        return notice;
      }

      function render() {
        refreshGlobalSyncIndicator();
        applyTheme(); document.body.dataset.cloudRole = S.cloudProfile ? (S.cloudProfile.status === "active" ? S.cloudProfile.role : "user") : "local"; document.body.dataset.cloudGate = (!S.cloudSession || !S.cloudProfile || S.cloudProfile.status!=="active" || !S.cloudProfile.name || !S.cloudProfile.phone) ? "auth" : "open"; saveState(); document.title = (S.settings.messName || "মেস ম্যানেজার") + " · হিসাব";
        $("month-label").textContent = monthLabel(S.month); var brand=$("brand-title"); if(brand) brand.textContent=S.settings.messName||"মেস ম্যানেজার";
        var profileButton=$("header-profile");
        if(profileButton){
          if(S.cloudProfile&&S.cloudProfile.status==="active"){
            var profileInitial=esc((S.cloudProfile.name||S.cloudProfile.email||"U").slice(0,1).toUpperCase());
            profileButton.innerHTML=S.cloudProfile.profile_image?'<img src="'+esc(S.cloudProfile.profile_image)+'" alt="প্রোফাইল">':'<span class="profile-avatar-fallback">'+profileInitial+'</span>';
            profileButton.hidden=false;
          }else{profileButton.hidden=true;profileButton.innerHTML="";}
        }
        if(cloudSessionRestoring){
          $("tabs").innerHTML="";
          $("app").innerHTML = localStateRecoveryNoticeHtml() + '<section class="card stack-sm mm-style-h5diyu" role="status" aria-live="polite"><div class="mm-style-1okfqvy">☁️</div><h2 class="sec">অ্যাকাউন্ট যাচাই হচ্ছে</h2><p class="small dim">আপনার আগের সেশন পুনরুদ্ধার করা হচ্ছে। একটু অপেক্ষা করুন…</p></section>';
          return;
        }
        if(document.body.dataset.cloudGate==="auth"){ $("tabs").innerHTML=""; $("app").innerHTML=localStateRecoveryNoticeHtml()+cloudGateHtml(); return; }
        var visibleTabs=TABS.filter(function(t){return cloudCanViewTab(t.id);});
        if(S.profileId==null&&!cloudCanViewTab(S.tab))S.tab=visibleTabs.length?visibleTabs[0].id:"my-profile";
        $("tabs").innerHTML = visibleTabs.map(function (t) {
          var cur = S.tab === t.id && S.profileId == null;
          return '<button aria-label="' + t.label + '"' + (cur ? ' aria-current="page"' : "") +
            ' data-mm-action="goTab" data-mm-tab="' + esc(t.id) + '"><span class="ic">' + t.icon + "</span>" + t.label + "</button>";
        }).join("");
        var data = compute(S.month);
        if(S.tab==="home"&&S.dashboardSummary&&S.dashboardSummary.month===S.month&&!cloudCanViewTab("meals")&&!cloudCanViewTab("expense")&&!cloudCanViewTab("deposit")&&!cloudCanViewTab("members"))data=S.dashboardSummary;
        var html = "";
        if (S.profileId != null) html = profileHtml(data);
        else if (S.tab === "home") html = homeHtml(data);
        else if (S.tab === "meals") html = mealsHtml(data);
        else if (S.tab === "expense") html = expensesHtml(data);
        else if (S.tab === "deposit") html = depositsHtml(data);
        else if (S.tab === "members") html = membersHtml(data);
        else if (S.tab === "history") html = historyHtml();
        else if (S.tab === "settings") html = settingsHtml();
        else if (S.tab === "my-profile") html = myProfileHtml();
        $("app").innerHTML = localStateRecoveryNoticeHtml() + html;
        if (S.profileId != null) prepareStatement();
        if (S.tab === "settings" && S.cloudSession) refreshCloudDashboard();
      }
      function goTab(tab) { if(!cloudCanViewTab(tab)){showToast("এই বিভাগ দেখার অনুমতি নেই");return;} S.tab = tab; S.profileId = null; ui.formError = ""; ui.bulkError = ""; render(); if(tab==="history"&&S.cloudProfile&&S.cloudProfile.role==="admin")loadAuditLog(false); }
      function shiftMonthUI(delta) {
        if(!cloudRequirePermission("settings_manage"))return;
        var p = S.month.split("-").map(Number);
        var d = new Date(p[0], p[1] - 1 + delta, 1);
        S.month = d.getFullYear() + "-" + pad(d.getMonth() + 1);
        ui.mealDate = null; ui.editingExpenseId = null;
        render();
      }
      function openProfile(id) { if(!cloudRequirePermission("members_view"))return; S.profileId = id; render(); window.scrollTo(0, 0); }
      function closeProfile() { S.profileId = null; render(); }

      /* ---------- হিসাব (হোম) ---------- */
      function homeHtml(data) {
        if (data.members.length === 0) {
          return '<section class="card welcome"><p class="emo">🏠</p>' +
            '<h2 class="mm-style-1b4ki4c">স্বাগতম!</h2>' +
            '<p class="dim mm-style-1dffxzd">শুরু করতে প্রথমে মেসের সদস্যদের যোগ করুন। তারপর জমা, বাজার খরচ আর প্রতিদিনের মিল তুললেই মিল রেট ও ব্যালেন্স নিজে নিজে হিসাব হয়ে যাবে।</p>' +
            '<button class="btn" data-mm-action="goTab" data-mm-tab="members">সদস্য যোগ করুন</button></section>';
        }
        var html = '<div class="stack"><section class="hero">' +
          '<p class="mm-style-1aaa409">মিল রেট (প্রতি মিল)</p>' +
          '<p class="big">' + (data.totalMeals > 0 ? taka(data.mealRate) : "—") + "</p>" +
          '<p class="small mm-style-1oiclhb">' +
            (data.totalMeals > 0
              ? "মিলের খরচ " + taka(data.mealExpenseTotal) + " ÷ মোট মিল " + num(data.totalMeals)
              : "মিল ও খরচ তুললেই মিল রেট বের হবে") + "</p>";
        if (data.fixedTotal > 0) {
          html += '<p class="small mm-style-5jwv1j">🏠 ভাড়া-বিল মোট ' + taka(data.fixedTotal) +
            " · জনপ্রতি " + taka(data.fixedSharePerMember) + " (" + bn(data.splitCount) + " জনে সমান ভাগ)</p>";
        }
        html += '<div class="grid3 mm-style-12mlj7z">' +
          [["মোট জমা", taka(data.totalDeposit)], ["মোট খরচ", taka(data.totalExpense)], ["হাতে আছে", taka(data.cashInHand)]]
            .map(function (x) { return '<div class="cell"><div class="l">' + x[0] + '</div><div class="v">' + x[1] + "</div></div>"; }).join("") +
          "</div></section>";
        var quickActions=[];
        if(cloudCanViewTab("meals"))quickActions.push('<button class="btn" type="button" data-mm-action="goTab" data-mm-tab="meals">🍛 আজকের মিল</button>');
        if(cloudCanViewTab("expense"))quickActions.push('<button class="btn" type="button" data-mm-action="goTab" data-mm-tab="expense">🛒 খরচ যোগ</button>');
        if(cloudCanViewTab("deposit"))quickActions.push('<button class="btn-ghost" type="button" data-mm-action="goTab" data-mm-tab="deposit">💰 জমা যোগ</button>');
        if(cloudCanViewTab("history"))quickActions.push('<button class="btn-ghost" type="button" data-mm-action="goTab" data-mm-tab="history">🕘 ইতিহাস দেখুন</button>');
        if(quickActions.length)html += '<section class="stack-sm"><h2 class="sec">দ্রুত কাজ</h2><div class="grid2">' + quickActions.join("") + '</div></section>';
        html += '<h2 class="sec">সদস্যদের ব্যালেন্স</h2><ul class="plain stack-sm">';
        var canOpenMemberProfiles=cloudCanViewTab("members");
        data.members.forEach(function (m) {
          html += '<li class="card mm-member-summary' + (m.active ? "" : " mm-member-inactive") + '">' +
            (canOpenMemberProfiles ? '<button class="member-btn" aria-label="' + esc(m.name) + '-এর প্রোফাইল ও বিবরণী দেখুন" data-mm-action="openProfile" data-mm-id="' + Number(m.id) + '">' : '<div class="member-btn" aria-label="' + esc(m.name) + '-এর ব্যালেন্সের সারাংশ">') +
            avatarHtml(m) +
            '<span class="grow"><span class="bold truncate mm-style-16x7aca">' + esc(m.name) + (m.active ? "" : " (নিষ্ক্রিয়)") + "</span>" +
            '<span class="small dim mm-style-16x7aca">জমা ' + taka(m.deposit) +
              (m.expensePaid > 0 ? " (নিজের খরচ " + taka(m.expensePaid) + ")" : "") +
              " · মিল " + num(m.meals) + " · মিল খরচ " + taka(m.mealCost) +
              (m.fixedShare > 0 ? " · ভাড়া-বিল " + taka(m.fixedShare) : "") + "</span></span>" +
            '<span class="mm-style-1ndon24"><span class="bold ' + (m.balance < 0 ? "neg" : "pos") + ' mm-style-10m9b1r">' + taka(m.balance) + "</span>" +
            '<span class="dim mm-style-1x6m5rc">' +
              (m.balance < 0 ? "দিতে হবে" : m.balance > 0 ? "ফেরত পাবেন" : "হিসাব মিলেছে") + (canOpenMemberProfiles ? " ›" : "") + "</span></span>" +
            (canOpenMemberProfiles ? "</button></li>" : "</div></li>");
        });
        html += '</ul><p class="small dim center">ব্যালেন্স = জমা − মিল খরচ − ভাড়া-বিলের সমান ভাগ' + (canOpenMemberProfiles ? ' · সদস্যের নামে ট্যাপ করলে তার প্রোফাইল ও মাসের বিবরণী খুলবে' : '') + '</p></div>';
        return html;
      }

      /* ---------- মিল ---------- */
      function mealCountFor(data, memberId, date) {
        var row = data.meals.find(function (m) { return m.memberId === memberId && m.date === date; });
        return row ? row.count : 0;
      }
      function mealsHtml(data) {
        if (data.members.length === 0) return emptyHtml("আগে সদস্য যোগ করুন, তারপর মিল তোলা যাবে।");
        var date = ui.mealDate && ui.mealDate.indexOf(S.month) === 0 ? ui.mealDate : defaultDate();
        ui.mealDate = date;
        var active = data.members.filter(function (m) { return m.active; });
        var dayTotal = active.reduce(function (s, m) { return s + mealCountFor(data, m.id, date); }, 0);
        var html = '<div class="stack"><div class="card">' +
          '<label class="f bold" for="meal-date">কোন দিনের মিল?</label>' +
          '<input id="meal-date" type="date" class="input" value="' + date + '" min="' + S.month + '-01" max="' + S.month + '-31" data-mm-action="setMealDate" />' +
          '<p class="dim mm-style-w26i1e">' + dateLabel(date) + ' — মোট মিল: <strong class="mm-style-16uma0v">' + num(dayTotal) + "</strong></p></div>";
        html += '<ul class="plain stack-sm">';
        active.forEach(function (m) {
          var c = mealCountFor(data, m.id, date);
          var mealRow=S.meals.find(function(x){return x.memberId===m.id&&x.date===date;});
          var canMutateMeal=!mealRow||cloudCanMutateRecord(mealRow);
          var canIncreaseMeal=canMutateMeal&&cloudHasPermission(mealRow?"meals_edit":"meals_add");
          var canDecreaseMeal=canMutateMeal&&cloudHasPermission(c<=0.5?"meals_delete":"meals_edit");
          var canClearMeal=canMutateMeal&&cloudHasPermission("meals_delete");
          html += '<li class="card row mm-style-bwh60m"><div class="grow">' +
            '<p class="bold truncate mm-style-1097461">' + esc(m.name) + '</p>' +
            '<p class="small dim mm-style-1097461">এ মাসে মোট ' + num(m.meals) + " মিল</p></div>" +
            '<button class="stepbtn minus" aria-label="' + esc(m.name) + '-এর মিল কমান"' + (c <= 0 || !canDecreaseMeal ? " disabled" : "") +
              ' data-mm-action="stepMeal" data-mm-id="' + Number(m.id) + '" data-mm-step="-0.5">−</button>' +
            '<input class="meal-input" aria-label="' + esc(m.name) + '-এর মিল ম্যানুয়ালি লিখুন" type="number" inputmode="decimal" step="0.5" placeholder="০" value="' + (c || "") +
              '" data-mm-action="manualMeal" data-mm-id="' + Number(m.id) + '"' + (canIncreaseMeal||canClearMeal ? "" : " disabled") + ' />' +
            '<button class="stepbtn plus" aria-label="' + esc(m.name) + '-এর মিল বাড়ান"' + (c >= 10 || !canIncreaseMeal ? " disabled" : "") +
              ' data-mm-action="stepMeal" data-mm-id="' + Number(m.id) + '" data-mm-step="0.5">+</button></li>';
        });
        html += "</ul>";
        html += '<p class="small dim center mm-style-1097461">+ / − চাপলে আধা মিল করে বাড়বে-কমবে, অথবা মাঝের বাক্সে নিজে সংখ্যা লিখে বাইরে ট্যাপ করুন।</p>';
        if(cloudHasPermission("meals_add"))html += '<button class="btn mm-style-akjizx" data-mm-action="fillDayMeals">যাদের মিল ওঠেনি, সবার ৩ মিল বসান</button>';
        var memberOptions = active.map(function (m) { return '<option value="' + m.id + '">' + esc(m.name) + "</option>"; }).join("");
        var totalOptions = active.map(function (m) {
          return '<option value="' + m.id + '">' + esc(m.name) + " (এখন " + num(m.meals) + " মিল)</option>";
        }).join("");
        html += '<section class="card stack mm-style-1web8hx"><h2 class="sec">📅 পুরো মাসের মিল একবারে</h2>' +
          '<div><label class="f" for="bulk-member">কার জন্য</label>' +
          '<select id="bulk-member" class="input"><option value="">সব সক্রিয় সদস্য</option>' + memberOptions + "</select></div>" +
          '<div><label class="f" for="bulk-perday">প্রতিদিন কয় মিল</label>' +
          '<input id="bulk-perday" type="number" inputmode="decimal" step="0.5" class="input" value="3" placeholder="৩" /></div>' +
          '<label class="check"><input type="checkbox" id="bulk-overwrite" /> আগের বসানো মিলও বদলে দিন</label>' +
          (cloudHasPermission("meals_add") ? '<button class="btn mm-style-akjizx" data-mm-action="bulkMonthMeals">পুরো মাসে বসান</button>' : "") +
          '<p class="small dim mm-style-1097461">টিক না দিলে শুধু যেদিনগুলোতে মিল ওঠেনি সেদিনগুলোতেই বসবে।</p></section>';
        html += '<section class="card stack mm-style-1web8hx"><h2 class="sec">🧮 মাসের মোট মিল একবারে</h2>' +
          '<div><label class="f" for="total-member">সদস্য</label>' +
          '<select id="total-member" class="input">' + totalOptions + "</select></div>" +
          '<div><label class="f" for="total-meals">এ মাসে মোট কয় মিল</label>' +
          '<input id="total-meals" type="number" inputmode="decimal" step="0.5" class="input" placeholder="যেমন: ৭৫" /></div>' +
          (cloudHasPermission("meals_add")&&cloudHasPermission("meals_edit")&&cloudHasPermission("meals_delete") ? '<button class="btn mm-style-akjizx" data-mm-action="monthMealTotal">মোট মিল বসান</button>' : "") +
          '<p class="small dim mm-style-1097461">মাস শেষে হিসাব মেলাতে কাজে লাগবে — ওই সদস্যের আগের মিল বদলে এই মোটটাই বসবে।</p>';
        if (ui.bulkError) html += '<p class="err" role="alert">' + esc(ui.bulkError) + "</p>";
        html += "</section></div>";
        return html;
      }
      function setMealDate(v) { if (v) { ui.mealDate = v; render(); } }
      function setMeal(memberId, date, count) {
        var row = S.meals.find(function (m) { return m.memberId === memberId && m.date === date; });
        if(row&&!cloudCanMutateRecord(row)){showToast("শুধু নিজের তৈরি মিলের তথ্য পরিবর্তন বা মুছতে পারবেন");return false;}
        var neededPermission=count<=0?(row?"meals_delete":null):(row?"meals_edit":"meals_add");
        if(neededPermission&&!cloudRequirePermission(neededPermission))return false;
        var before = cloneData(row || null);
        if (count <= 0) { if (row) S.meals = S.meals.filter(function (m) { return m !== row; }); }
        else if (row) { row.count = count; row.updatedAt=new Date().toISOString(); }
        else { row = { id: S.nextId++, memberId: memberId, date: date, count: count, ownerUserId:S.cloudSession&&S.cloudSession.user?S.cloudSession.user.id:null, updatedAt:new Date().toISOString() }; S.meals.push(row); }
        var after = S.meals.find(function (m) { return m.memberId === memberId && m.date === date; }) || null;
        if (JSON.stringify(before) !== JSON.stringify(after)) {
          var who = memberById(memberId);
          logHistory(after ? (before ? "সম্পাদনা" : "যোগ") : "মুছুন","মিল",before,after,(who ? who.name : "সদস্য") + " · " + date);
        }
        return true;
      }
      function stepMeal(memberId, delta) {
        var data = compute(S.month);
        var c = mealCountFor(data, memberId, ui.mealDate);
        if(setMeal(memberId, ui.mealDate, Math.min(10, Math.max(0, c + delta)))===false)return;
        showToast("মিল বসানো হয়েছে ✓");
        render();
      }
      function manualMeal(memberId, input) {
        var v = Number(input.value);
        if (input.value === "" || isNaN(v) || v < 0 || v > 10) { render(); return; }
        if(setMeal(memberId, ui.mealDate, v)===false)return;
        showToast("মিল বসানো হয়েছে ✓");
        render();
      }
      function fillDayMeals() {
        if(!cloudRequirePermission("meals_add"))return;
        var data = compute(S.month);
        data.members.filter(function (m) { return m.active; }).forEach(function (m) {
          if (mealCountFor(data, m.id, ui.mealDate) === 0) setMeal(m.id, ui.mealDate, 3);
        });
        showToast("মিল বসানো হয়েছে ✓");
        render();
      }
      function daysInMonth(month) {
        var p = month.split("-").map(Number);
        return new Date(p[0], p[1], 0).getDate();
      }
      function bulkMonthMeals() {
        if(!cloudRequirePermission("meals_add"))return;
        var v = Number($("bulk-perday").value);
        if ($("bulk-perday").value === "" || isNaN(v) || v < 0 || v > 10) {
          ui.bulkError = "প্রতিদিনের মিল ০ থেকে ১০-এর মধ্যে লিখুন"; render(); return;
        }
        ui.bulkError = "";
        var memberId = $("bulk-member").value ? Number($("bulk-member").value) : null;
        var overwrite = $("bulk-overwrite").checked;
        if(overwrite&&!cloudRequirePermission("meals_edit"))return;
        var targets = memberId != null
          ? S.members.filter(function (m) { return m.id === memberId; })
          : S.members.filter(function (m) { return m.active; });
        var days = daysInMonth(S.month);
        targets.forEach(function (m) {
          for (var d = 1; d <= days; d++) {
            var date = S.month + "-" + pad(d);
            var exists = S.meals.some(function (x) { return x.memberId === m.id && x.date === date; });
            if (exists && !overwrite) continue;
            setMeal(m.id, date, v);
          }
        });
        showToast("পুরো মাসের মিল বসানো হয়েছে ✓");
        render();
      }
      function monthMealTotal() {
        if(!cloudRequirePermission("meals_add")||!cloudRequirePermission("meals_edit")||!cloudRequirePermission("meals_delete"))return;
        var v = Number($("total-meals").value);
        var memberId = $("total-member").value ? Number($("total-member").value) : null;
        if (memberId == null) { ui.bulkError = "সদস্য বেছে নিন"; render(); return; }
        if ($("total-meals").value === "" || isNaN(v) || v < 0 || v > 310) {
          ui.bulkError = "মোট মিল সঠিকভাবে লিখুন"; render(); return;
        }
        ui.bulkError = "";
        S.meals = S.meals.filter(function (m) {
          return !(m.memberId === memberId && m.date.indexOf(S.month + "-") === 0);
        });
        if (v > 0) {
          var days = daysInMonth(S.month);
          var halfUnits = Math.round(v * 2);
          var base = Math.floor(halfUnits / days);
          var remainder = halfUnits - base * days;
          for (var d = 1; d <= days; d++) {
            var units = base;
            if (remainder > 0) { units += 1; remainder -= 1; }
            if (units > 0) setMeal(memberId, S.month + "-" + pad(d), units / 2);
          }
        }
        showToast("মাসের মোট মিল বসানো হয়েছে ✓");
        render();
      }

      /* ---------- খরচ ---------- */
      function expensesHtml(data) {
        var editing = ui.editingExpenseId != null
          ? S.expenses.find(function (e) { return e.id === ui.editingExpenseId; }) : null;
        var f = editing || { title: "", amount: "", date: defaultDate(), category: "বাজার", paidBy: null };
        var canSubmitExpense=cloudHasPermission(editing?"expenses_edit":"expenses_add");
        var html = '<div class="stack">';
        if(canSubmitExpense){ html += '<form class="card stack mm-form-stack' + (editing ? " editing" : "") + '" data-mm-action="submitExpense">' +
          '<h2 class="sec">' + (editing ? "✏️ খরচ বদলান" : "🛒 নতুন খরচ") + "</h2>" +
          '<div><label class="f" for="exp-title">বিবরণ</label>' +
          '<input id="exp-title" class="input" value="' + esc(f.title) + '" placeholder="যেমন: চাল ২৫ কেজি, মাছ-সবজি" /></div>' +
          '<div class="grid2">' +
          '<div><label class="f" for="exp-amount">টাকা (৳)</label>' +
          '<input id="exp-amount" type="number" inputmode="decimal" step="any" class="input" value="' + (f.amount === "" ? "" : f.amount) + '" placeholder="৫০০" /></div>' +
          '<div><label class="f" for="exp-date">তারিখ</label>' +
          '<input id="exp-date" type="date" class="input" value="' + f.date + '" /></div>' +
          '<div><label class="f" for="exp-cat">ধরন</label><select id="exp-cat" class="input">' +
          CATEGORIES.map(function (c) {
            return '<option' + (c === f.category ? " selected" : "") + ">" + c + "</option>";
          }).join("") + "</select></div>" +
          '<div><label class="f" for="exp-paid">কে খরচ করেছেন</label><select id="exp-paid" class="input">' +
          '<option value="">মেসের টাকা থেকে (কারো নামে জমা নয়)</option>' +
          S.members.map(function (m) {
            return '<option value="' + m.id + '"' + (f.paidBy === m.id ? " selected" : "") + ">" + esc(m.name) + "</option>";
          }).join("") + "</select></div></div>" +
          '<p class="small dim mm-style-1097461">বুয়ার বেতন, বাসা ভাড়া, গ্যাস বিল, বিদ্যুৎ বিল ও পানি বিল সক্রিয় সদস্যদের মধ্যে সমান ভাগ হবে; বাজার ও অন্যান্য খরচ মিল রেটে যাবে। কোনো সদস্য নিজের পকেট থেকে খরচ করলে তাকে বেছে নিন — সেই টাকা অটোমেটিক তার নামে জমা হয়ে জমার তালিকায় দেখাবে।</p>';
        if (ui.formError) html += '<p class="err" role="alert">' + esc(ui.formError) + "</p>";
        html += '<div class="row"><button type="submit" class="btn grow">' +
          (editing ? "বদল সংরক্ষণ করুন" : "খরচ যোগ করুন") + "</button>" +
          (editing ? '<button type="button" class="btn-ghost" data-mm-action="cancelEditExpense">বাতিল</button>' : "") +
          "</div></form>"; }
        html += '<h2 class="sec">এ মাসের খরচ — মোট ' + taka(data.totalExpense) + "</h2>";
        var byCat = CATEGORIES.map(function (c) {
          return { category: c, total: data.expenses.filter(function (e) { return e.category === c; })
            .reduce(function (s, e) { return s + e.amount; }, 0) };
        }).filter(function (c) { return c.total > 0; });
        if (byCat.length > 0) {
          var icons = { "বুয়ার বেতন": "🧹", "বাসা ভাড়া": "🏠", "গ্যাস বিল": "🔥", "বিদ্যুৎ বিল": "💡", "পানি বিল": "🚰", "বাজার": "🛒", "অন্যান্য": "📌" };
          html += '<ul class="plain grid2" aria-label="ধরন অনুযায়ী খরচ">' + byCat.map(function (c) {
            return '<li class="card row mm-style-84j5kh"><span>' +
              icons[c.category] + " " + c.category + "</span><strong>" + taka(c.total) + "</strong></li>";
          }).join("") + "</ul>";
        }
        if (data.expenses.length === 0) html += emptyHtml("এ মাসে এখনো কোনো খরচ ওঠেনি।");
        else {
          html += '<ul class="plain stack-sm">' + data.expenses.map(function (e) {
            var payer = e.paidBy != null ? memberById(e.paidBy) : null;
            return '<li class="card row mm-expense-row' + (ui.editingExpenseId === e.id ? " mm-expense-row-editing" : "") + '">' +
              '<div class="grow"><p class="bold truncate mm-style-1097461">' + esc(e.title) + "</p>" +
              '<p class="small dim mm-style-1097461">' + dateLabel(e.date) + " · " + esc(e.category) +
              (payer ? " · " + esc(payer.name) : "") + "</p></div>" +
              '<p class="bold mm-style-1097461">' + taka(e.amount) + "</p>" +
              (cloudHasPermission("expenses_edit")&&cloudCanMutateRecord(e) ? '<button class="iconbtn" aria-label="' + esc(e.title) + ' খরচ বদলান" data-mm-action="startEditExpense" data-mm-id="' + Number(e.id) + '">✏️</button>' : "") +
              (cloudHasPermission("expenses_delete")&&cloudCanMutateRecord(e) ? '<button class="iconbtn mm-style-7t892x" aria-label="' + esc(e.title) + ' খরচ মুছুন" data-mm-action="deleteExpense" data-mm-id="' + Number(e.id) + '">🗑</button>' : "") + '</li>';
          }).join("") + "</ul>";
        }
        html += "</div>";
        return html;
      }
      function submitExpense(ev) {
        if(!cloudRequirePermission(ui.editingExpenseId!=null?"expenses_edit":"expenses_add"))return false;
        ev.preventDefault();
        var title = $("exp-title").value.trim();
        var amount = Number($("exp-amount").value);
        if (!title) { ui.formError = "খরচের বিবরণ লিখুন (যেমন: চাল, মাছ, সবজি)"; render(); return false; }
        if (!amount || amount <= 0) { ui.formError = "সঠিক টাকার পরিমাণ লিখুন"; render(); return false; }
        ui.formError = "";
        var payload = {
          title: title, amount: amount, date: $("exp-date").value || defaultDate(),
          category: $("exp-cat").value,
          paidBy: $("exp-paid").value ? Number($("exp-paid").value) : null,
          updatedAt:new Date().toISOString()
        };
        if (ui.editingExpenseId != null) {
          var e = S.expenses.find(function (x) { return x.id === ui.editingExpenseId; });
          if (e) { var before = cloneData(e); Object.assign(e, payload); logHistory("সম্পাদনা","খরচ",before,e,e.title); }
          ui.editingExpenseId = null;
          showToast("খরচ বদলানো হয়েছে ✓");
        } else {
          payload.id = S.nextId++;
          payload.ownerUserId=S.cloudSession&&S.cloudSession.user?S.cloudSession.user.id:null;
          S.expenses.push(payload);
          logHistory("যোগ","খরচ",null,payload,payload.title);
          showToast("খরচ যোগ হয়েছে ✓");
        }
        render();
        return false;
      }
      function startEditExpense(id) {
        if(!cloudRequirePermission("expenses_edit"))return;
        var row=S.expenses.find(function(x){return x.id===id;});if(!cloudCanMutateRecord(row)){showToast("শুধু নিজের তৈরি খরচ সম্পাদনা করতে পারবেন");return;}
        ui.editingExpenseId = id; ui.formError = "";
        render(); window.scrollTo({ top: 0, behavior: "smooth" });
      }
      function cancelEditExpense() { ui.editingExpenseId = null; ui.formError = ""; render(); }
      function deleteExpense(id) {
        if(!cloudRequirePermission("expenses_delete"))return;
        var removed = S.expenses.find(function(e){return e.id===id;});if(removed&&!cloudCanMutateRecord(removed)){showToast("শুধু নিজের তৈরি খরচ মুছতে পারবেন");return;}
        if (removed) logHistory("মুছুন","খরচ",removed,null,removed.title);
        S.expenses = S.expenses.filter(function (e) { return e.id !== id; });
        if (ui.editingExpenseId === id) ui.editingExpenseId = null;
        showToast("খরচ মুছে ফেলা হয়েছে");
        render();
      }

      /* ---------- জমা ---------- */
      function depositsHtml(data) {
        if (data.members.length === 0) return emptyHtml("আগে সদস্য যোগ করুন, তারপর জমা তোলা যাবে।");
        var editing = ui.editingDepositId != null ? S.deposits.find(function(d){return d.id===ui.editingDepositId;}) : null;
        var canSubmitDeposit=cloudHasPermission(editing?"deposits_edit":"deposits_add");
        var html = '<div class="stack">';
        if(canSubmitDeposit){ html += '<form class="card stack mm-form-stack' + (editing ? " editing" : "") + '" data-mm-action="submitDeposit">' +
          '<h2 class="sec">' + (editing ? "✏️ জমার তথ্য বদলান" : "💰 নতুন জমা") + '</h2>' +
          '<div><label class="f" for="dep-member">সদস্য</label><select id="dep-member" class="input">' +
          S.members.map(function (m) { return '<option value="' + m.id + '"' + (editing && editing.memberId===m.id ? " selected" : "") + '>' + esc(m.name) + "</option>"; }).join("") +
          "</select></div>" +
          '<div class="grid2"><div><label class="f" for="dep-amount">টাকা (৳)</label>' +
          '<input id="dep-amount" type="number" inputmode="decimal" step="any" class="input" value="' + (editing ? editing.amount : "") + '" placeholder="৩০০০" /></div>' +
          '<div><label class="f" for="dep-date">তারিখ</label>' +
          '<input id="dep-date" type="date" class="input" value="' + (editing ? esc(editing.date) : defaultDate()) + '" /></div></div>' +
          '<div><label class="f" for="dep-note">নোট (ঐচ্ছিক)</label>' +
          '<input id="dep-note" class="input" value="' + (editing ? esc(editing.note || "") : "") + '" placeholder="যেমন: বিকাশে পাঠিয়েছেন" /></div>';
        if (ui.formError) html += '<p class="err" role="alert">' + esc(ui.formError) + "</p>";
        html += '<div class="row"><button type="submit" class="btn grow">' + (editing ? "বদল সংরক্ষণ করুন" : "জমা যোগ করুন") + '</button>' +
          (editing ? '<button type="button" class="btn-ghost" data-mm-action="cancelEditDeposit">বাতিল</button>' : "") + '</div></form>'; }
        html += '<h2 class="sec">এ মাসের জমা — মোট ' + taka(data.totalDeposit) + "</h2>";
        var rows = data.deposits.map(function (d) {
          var m = memberById(d.memberId);
          return { key: "dep" + d.id, name: m ? m.name : "", amount: d.amount, date: d.date, sub: d.note, depositId: d.id };
        }).concat(data.expenses.filter(function (e) { return e.paidBy != null; }).map(function (e) {
          var m = memberById(e.paidBy);
          return { key: "exp" + e.id, name: m ? m.name : "", amount: e.amount, date: e.date,
            sub: "নিজের খরচ থেকে জমা · " + e.title, depositId: null };
        })).sort(function (a, b) { return b.date.localeCompare(a.date); });
        if (rows.length === 0) html += emptyHtml("এ মাসে এখনো কোনো জমা ওঠেনি।");
        else {
          html += '<ul class="plain stack-sm">' + rows.map(function (d) {
            return '<li class="card row"><div class="grow"><p class="bold truncate mm-style-1097461">' + esc(d.name) + "</p>" +
              '<p class="small dim mm-style-1097461">' + dateLabel(d.date) + (d.sub ? " · " + esc(d.sub) : "") + "</p></div>" +
              '<p class="bold pos mm-style-1097461">' + taka(d.amount) + "</p>" +
              (d.depositId != null
                ? (cloudHasPermission("deposits_edit")&&cloudCanMutateRecord(S.deposits.find(function(x){return x.id===d.depositId;})) ? '<button class="iconbtn" aria-label="' + esc(d.name) + '-এর জমা সম্পাদনা" data-mm-action="startEditDeposit" data-mm-id="' + Number(d.depositId) + '">✏️</button>' : "") +
                  (cloudHasPermission("deposits_delete")&&cloudCanMutateRecord(S.deposits.find(function(x){return x.id===d.depositId;})) ? '<button class="iconbtn mm-style-7t892x" aria-label="' + esc(d.name) + '-এর জমা মুছুন" data-mm-action="deleteDeposit" data-mm-id="' + Number(d.depositId) + '">🗑</button>' : "")
                : '<span class="iconbtn dim" title="খরচের পেজ থেকে মুছতে হবে">🛒</span>') +
              "</li>";
          }).join("") + "</ul>";
        }
        html += '<p class="small dim center mm-style-1097461">🛒 চিহ্নিত জমাগুলো সদস্যের নিজের খরচ থেকে এসেছে — মুছতে বা সম্পাদনা করতে খরচের পেজে যান।</p></div>';
        return html;
      }
      function submitDeposit(ev) {
        if(!cloudRequirePermission(ui.editingDepositId!=null ? "deposits_edit" : "deposits_add"))return false;
        ev.preventDefault();
        var memberId = Number($("dep-member").value), amount = Number($("dep-amount").value);
        if (!memberId) { ui.formError = "সদস্য বেছে নিন"; render(); return false; }
        if (!amount || amount <= 0) { ui.formError = "সঠিক টাকার পরিমাণ লিখুন"; render(); return false; }
        ui.formError = "";
        var payload = { memberId: memberId, amount: amount, date: $("dep-date").value || defaultDate(), note: $("dep-note").value.trim(), updatedAt:new Date().toISOString() };
        if (ui.editingDepositId != null) {
          var dep = S.deposits.find(function(d){return d.id===ui.editingDepositId;});
          if (dep) { var before = cloneData(dep); Object.assign(dep,payload); logHistory("সম্পাদনা","জমা",before,dep,(memberById(memberId)||{}).name || "জমা"); }
          ui.editingDepositId = null; showToast("জমার তথ্য বদলানো হয়েছে ✓");
        } else {
          payload.id = S.nextId++; payload.ownerUserId=S.cloudSession&&S.cloudSession.user?S.cloudSession.user.id:null; S.deposits.push(payload);
          logHistory("যোগ","জমা",null,payload,(memberById(memberId)||{}).name || "জমা"); showToast("জমা যোগ হয়েছে ✓");
        }
        render(); return false;
      }
      function startEditDeposit(id) {
        if(!cloudRequirePermission("deposits_edit"))return;var row=S.deposits.find(function(x){return x.id===id;});if(!cloudCanMutateRecord(row)){showToast("শুধু নিজের তৈরি জমা সম্পাদনা করতে পারবেন");return;}
        ui.editingDepositId=id; ui.formError=""; render(); window.scrollTo({top:0,behavior:"smooth"});
      }
      function cancelEditDeposit(){ui.editingDepositId=null;ui.formError="";render();}
      function deleteDeposit(id) {
        if(!cloudRequirePermission("deposits_delete"))return;
        var removed = S.deposits.find(function(d){return d.id===id;});if(removed&&!cloudCanMutateRecord(removed)){showToast("শুধু নিজের তৈরি জমা মুছতে পারবেন");return;}
        if (removed) logHistory("মুছুন","জমা",removed,null,(memberById(removed.memberId)||{}).name || "জমা");
        S.deposits = S.deposits.filter(function (d) { return d.id !== id; });
        showToast("জমা মুছে ফেলা হয়েছে");
        render();
      }

      /* ---------- সদস্য ---------- */
      function membersHtml(data) {
        var canManageMembers=cloudHasPermission("members_manage");
        var html = '<div class="stack">';
        if(canManageMembers){ html += '<form class="card stack mm-style-1web8hx" data-mm-action="submitMember">' +
          '<h2 class="sec">👥 নতুন সদস্য</h2>' +
          '<div><label class="f" for="mem-name">নাম</label>' +
          '<input id="mem-name" class="input" placeholder="যেমন: রাহিম" /></div>' +
          '<div><label class="f" for="mem-phone">হোয়াটসঅ্যাপ নম্বর (ঐচ্ছিক)</label>' +
          '<input id="mem-phone" type="tel" class="input" placeholder="01XXXXXXXXX" /></div>' +
          '<div class="row">' +
          (ui.newMemberPhoto
            ? '<img class="avatar md" src="' + ui.newMemberPhoto + '" alt="বেছে নেওয়া ছবি" />'
            : '<span class="avatar md mm-style-ow9qc5" aria-hidden="true">📷</span>') +
          '<label class="filebtn">' + (ui.newMemberPhoto ? "ছবি বদলান" : "ছবি যোগ করুন (ঐচ্ছিক)") +
          '<input aria-label="নতুন সদস্যের ছবি বেছে নিন" type="file" accept="image/*" class="hidden-file" data-mm-action="pickNewPhoto" /></label>' +
          (ui.newMemberPhoto ? '<button type="button" class="iconbtn mm-style-fba6d5" data-mm-action="clearNewPhoto">ছবি বাদ দিন</button>' : "") +
          "</div>";
        if (ui.formError) html += '<p class="err" role="alert">' + esc(ui.formError) + "</p>";
        html += '<button type="submit" class="btn mm-style-akjizx">সদস্য যোগ করুন</button></form>'; }

        var editing = ui.editingMemberId != null ? memberById(ui.editingMemberId) : null;
        if (editing && canManageMembers) {
          html += '<form class="card stack editing mm-style-1web8hx" data-mm-action="submitEditMember">' +
            '<h2 class="sec">তথ্য বদলান</h2>' +
            '<div><label class="f" for="edit-name">নাম</label>' +
            '<input id="edit-name" class="input" value="' + esc(editing.name) + '" /></div>' +
            '<div><label class="f" for="edit-phone">হোয়াটসঅ্যাপ নম্বর</label>' +
            '<input id="edit-phone" type="tel" class="input" value="' + esc(editing.phone) + '" /></div>' +
            '<div class="row">' + avatarHtml(editing, "md") +
            '<label class="filebtn">' + (editing.photo ? "📷 ছবি বদলান" : "📷 ছবি যোগ করুন") +
            '<input aria-label="' + esc(editing.name) + '-এর ছবি বেছে নিন" type="file" accept="image/*" class="hidden-file" data-mm-action="pickEditPhoto" /></label>' +
            (editing.photo ? '<button type="button" class="iconbtn mm-style-fba6d5" data-mm-action="removeEditPhoto">ছবি মুছুন</button>' : "") +
            "</div>" +
            '<label class="check"><input type="checkbox" id="edit-active"' + (editing.active ? " checked" : "") +
            ' /> সক্রিয় সদস্য (মিলের তালিকায় থাকবেন, ভাড়া-বিলের ভাগ পাবেন)</label>' +
            '<div class="row"><button type="submit" class="btn grow">সংরক্ষণ করুন</button>' +
            '<button type="button" class="btn-ghost" data-mm-action="cancelEditMember">বাতিল</button></div></form>';
        }

        html += '<h2 class="sec">সদস্য তালিকা (' + bn(data.members.length) + " জন)</h2>";
        if (data.members.length === 0) html += emptyHtml("এখনো কোনো সদস্য নেই। উপরে নাম লিখে প্রথম সদস্য যোগ করুন।");
        else {
          html += '<ul class="plain stack-sm">' + data.members.map(function (m) {
            var row = '<li class="card' + (m.active ? "" : " mm-member-inactive") + '"><div class="row">' +
              avatarHtml(m) +
              '<button class="member-btn grow" aria-label="' + esc(m.name) + '-এর প্রোফাইল ও বিবরণী দেখুন" data-mm-action="openProfile" data-mm-id="' + Number(m.id) + '">' +
              '<span class="grow"><span class="bold truncate mm-style-16x7aca">' + esc(m.name) + (m.active ? "" : " (নিষ্ক্রিয়)") + "</span>" +
              '<span class="small dim mm-style-16x7aca">' + esc(m.phone || "নম্বর নেই") +
              " · জমা " + taka(m.deposit) + " · মিল " + num(m.meals) + " · ব্যক্তিগত তথ্য ›</span></span></button>" +
              (cloudHasPermission("members_manage")&&cloudCanMutateRecord(m) ? '<button class="iconbtn" aria-label="' + esc(m.name) + '-এর তথ্য বদলান" data-mm-action="startEditMember" data-mm-id="' + Number(m.id) + '">✏️</button>' : "") +
              (S.cloudSession && (!S.cloudProfile || S.cloudProfile.role !== "admin") ? "" : '<button class="iconbtn" aria-label="' + esc(m.name) + '-কে মুছুন" data-mm-action="askDeleteMember" data-mm-id="' + Number(m.id) + '">🗑</button>') + '</div>';
            if (ui.confirmDeleteId === m.id) {
              row += '<div class="confirm"><p class="mm-style-1w1t4d4">' + esc(m.name) +
                "-কে মুছলে তার সব জমা ও মিলের হিসাবও মুছে যাবে। নিশ্চিত?</p>" +
                '<div class="row"><button class="danger-btn" data-mm-action="deleteMember" data-mm-id="' + Number(m.id) + '">হ্যাঁ, মুছুন</button>' +
                '<button class="btn-ghost" data-mm-action="askDeleteMember">না, থাক</button></div></div>';
            }
            return row + "</li>";
          }).join("") + "</ul>";
        }
        html += "</div>";
        return html;
      }
      function submitMember(ev) {
        if(!cloudRequirePermission("members_manage"))return false;
        ev.preventDefault();
        var name = $("mem-name").value.trim();
        if (!name) { ui.formError = "সদস্যের নাম লিখুন"; render(); return false; }
        ui.formError = "";
        var member = { id: S.nextId++, name: name, phone: $("mem-phone").value.trim(),
          photo: ui.newMemberPhoto, active: true, ownerUserId: S.cloudSession&&S.cloudSession.user?S.cloudSession.user.id:null, updatedAt:new Date().toISOString() };
        S.members.push(member);
        logHistory("যোগ","সদস্য",null,member,name);
        ui.newMemberPhoto = null;
        showToast("সদস্য যোগ হয়েছে ✓");
        render();
        return false;
      }
      function startEditMember(id) { if(!cloudRequirePermission("members_manage"))return;var m=memberById(id);if(!cloudCanMutateRecord(m)){showToast("শুধু নিজের তৈরি সদস্য সম্পাদনা করতে পারবেন");return;}ui.editingMemberId = id; render(); }
      function cancelEditMember() { ui.editingMemberId = null; render(); }
      function submitEditMember(ev) {
        if(!cloudRequirePermission("members_manage"))return false;
        ev.preventDefault();
        var m = memberById(ui.editingMemberId);if(m&&!cloudCanMutateRecord(m)){showToast("শুধু নিজের তৈরি সদস্য সম্পাদনা করতে পারবেন");return false;}
        var name = $("edit-name").value.trim();
        if (m && name) {
          var before = cloneData(m);
          m.name = name;
          m.phone = $("edit-phone").value.trim();
          m.active = $("edit-active").checked;
          m.updatedAt=new Date().toISOString();
          logHistory("সম্পাদনা","সদস্য",before,m,m.name);
        }
        ui.editingMemberId = null;
        showToast("সদস্যের তথ্য বদলেছে ✓");
        render();
        return false;
      }
      function askDeleteMember(id) { ui.confirmDeleteId = id; render(); }
      function deleteMember(id) {
        if(S.cloudSession&&(!S.cloudProfile||S.cloudProfile.role!=="admin"||S.cloudProfile.status!=="active")){showToast("শুধু সক্রিয় Admin সদস্য মুছতে পারবেন");return;}
        if(!cloudRequirePermission("members_manage")||!cloudRequirePermission("meals_delete")||!cloudRequirePermission("deposits_delete")||!cloudRequirePermission("expenses_edit"))return;
        var oldMember = memberById(id);if(oldMember&&!cloudCanMutateRecord(oldMember)){showToast("শুধু নিজের তৈরি সদস্য মুছতে পারবেন");return;}
        if(!S.cloudProfile||S.cloudProfile.role!=="admin"){var linkedOtherData=S.deposits.some(function(d){return d.memberId===id&&!cloudCanMutateRecord(d);})||S.meals.some(function(m){return m.memberId===id&&!cloudCanMutateRecord(m);})||S.expenses.some(function(e){return e.paidBy===id&&!cloudCanMutateRecord(e);});if(linkedOtherData){showToast("এই সদস্যের সঙ্গে অন্য ব্যবহারকারীর তৈরি তথ্য যুক্ত আছে—Admin-এর সাহায্য নিন");return;}}
        if (oldMember) logHistory("মুছুন","সদস্য",{member:oldMember,
          deposits:S.deposits.filter(function(d){return d.memberId===id;}),
          meals:S.meals.filter(function(m){return m.memberId===id;}),
          linkedExpenses:S.expenses.filter(function(e){return e.paidBy===id;})},null,oldMember.name);
        S.members = S.members.filter(function (m) { return m.id !== id; });
        S.deposits = S.deposits.filter(function (d) { return d.memberId !== id; });
        S.meals = S.meals.filter(function (m) { return m.memberId !== id; });
        S.expenses.forEach(function (e) { if (e.paidBy === id) e.paidBy = null; });
        ui.confirmDeleteId = null;
        if (ui.editingMemberId === id) ui.editingMemberId = null;
        showToast("সদস্য মুছে ফেলা হয়েছে");
        render();
      }

      var cloudSyncTimer = null;
      var cloudApplyingRemote = false;
      var cloudUsersCache = [];
      var cloudPermissionCache = {};
      var lastCloudSnapshot = null;
      function cloudCanMutateRecord(record){if(!S.cloudSession)return true;if(!S.cloudProfile||S.cloudProfile.status!=="active")return false;if(S.cloudProfile.role==="admin")return true;return !!record&&!!S.cloudSession.user&&record.ownerUserId===S.cloudSession.user.id;}
      function cloudHasPermission(key){
        if(!S.cloudSession)return true;
        if(!S.cloudProfile||S.cloudProfile.status!=="active")return false;
        if(S.cloudProfile.role==="admin")return true;
        if(key==="backup_restore")return false;
        return cloudPermissionCache[key]===true;
      }
      function cloudRequirePermission(key){
        if(cloudHasPermission(key))return true;
        showToast("এই কাজের অনুমতি আপনার অ্যাকাউন্টে নেই");
        return false;
      }
      function cloudCanViewTab(tab){
        if(tab==="settings")return ["settings_manage","backup_export","backup_restore"].some(cloudHasPermission);
        var access={
          home:["dashboard_view"],
          members:["members_view","members_manage"],
          meals:["meals_view","meals_add","meals_edit","meals_delete"],
          deposit:["deposits_view","deposits_add","deposits_edit","deposits_delete"],
          expense:["expenses_view","expenses_add","expenses_edit","expenses_delete"],
          history:["reports_view"]
        }[tab];
        return !access||access.some(cloudHasPermission);
      }
      var cloudPermissionRefreshPromise=null;
      async function cloudRefreshPermissions(){
        if(!S.cloudSession||!S.cloudProfile||!window.MessCloud||cloudPermissionRefreshPromise)return;
        var refreshUserId=S.cloudSession.user&&S.cloudSession.user.id;
        if(!refreshUserId)return;
        cloudPermissionRefreshPromise=(async function(){
          try{
            var profile=await window.MessCloud.getMyProfile();
            var permissions=profile&&profile.status==="active"?await window.MessCloud.getMyPermissions():{};
            // A request started for a previous account must never overwrite the
            // profile or permission cache after logout or an account switch.
            if(!S.cloudSession||!S.cloudSession.user||S.cloudSession.user.id!==refreshUserId)return;
            if(profile&&profile.user_id!==refreshUserId)return;
            var changed=JSON.stringify(profile)!==JSON.stringify(S.cloudProfile)||
              JSON.stringify(permissions)!==JSON.stringify(cloudPermissionCache);
            S.cloudProfile=profile;
            cloudPermissionCache=permissions||{};
            if(changed)render();
          }catch(error){console.warn("Permission refresh deferred",error);}
          finally{
            cloudPermissionRefreshPromise=null;
            if(S.cloudSession&&S.cloudSession.user&&S.cloudSession.user.id!==refreshUserId)cloudRefreshPermissions();
          }
        })();
        await cloudPermissionRefreshPromise;
      }
      document.addEventListener("visibilitychange",function(){
        if(document.visibilityState==="visible")cloudRefreshPermissions();
      });
      window.addEventListener("focus",cloudRefreshPermissions);
      var CLOUD_BASELINE_PREFIX="mess-manager-cloud-baseline-v1:";
      var CLOUD_OWNER_KEY="mess-manager-cloud-owner-v1";
      var cloudSyncInFlight=0;
      function cloudBaselineKey(userId){return CLOUD_BASELINE_PREFIX+String(userId||"");}
      function cloudSnapshotHash(snapshot){
        var a=2166136261,b=2246822519;
        for(var i=0;i<snapshot.length;i++){var ch=snapshot.charCodeAt(i);a=Math.imul(a^ch,16777619);b=Math.imul(b^ch,3266489917);}
        return snapshot.length+":"+(a>>>0).toString(16)+":"+(b>>>0).toString(16);
      }
      function readCloudBaseline(userId){try{var raw=localStorage.getItem(cloudBaselineKey(userId));var item=raw?JSON.parse(raw):null;return item&&typeof item.hash==="string"?item:null;}catch(_){return null;}}
      function writeCloudBaseline(userId,remoteRevision,snapshot){
        if(!userId||!Number.isFinite(Number(remoteRevision))||typeof snapshot!=="string")return;
        try{localStorage.setItem(cloudBaselineKey(userId),JSON.stringify({revision:Number(remoteRevision),hash:cloudSnapshotHash(snapshot),snapshot:snapshot}));localStorage.setItem(CLOUD_OWNER_KEY,String(userId));}catch(error){console.warn("Cloud baseline persistence failed",error);}
      }
      function cloudPayload(){return {month:S.month,members:S.members,deposits:S.deposits,expenses:S.expenses,meals:S.meals,preparerName:S.preparerName,nextId:S.nextId,history:S.history||[],settings:S.settings};}
      // Three-way merge by stable record ID. Independent edits/additions/deletions
      // are combined; same-record conflicts use updatedAt, then local wins ties.
      function mergeCloudSnapshots(base,local,remote){
        var merged={};
        var remoteHistory=Array.isArray(remote.history)?remote.history:[],localHistory=Array.isArray(local.history)?local.history:[];
        var mergedHistory=remoteHistory.concat(localHistory.filter(function(x){return !remoteHistory.some(function(y){return JSON.stringify(x)===JSON.stringify(y);});}));
        ["members","deposits","expenses","meals"].forEach(function(key){
          var b=Array.isArray(base[key])?base[key]:[],l=Array.isArray(local[key])?local[key]:[],r=Array.isArray(remote[key])?remote[key]:[];
          var ids=[],seen={};[b,l,r].forEach(function(rows){rows.forEach(function(x){var k=String(x.id);if(!seen[k]){seen[k]=true;ids.push(k);}});});
          var bm={},lm={},rm={};b.forEach(function(x){bm[String(x.id)]=x;});l.forEach(function(x){lm[String(x.id)]=x;});r.forEach(function(x){rm[String(x.id)]=x;});
          merged[key]=[];
          ids.forEach(function(id){
            var bv=bm[id],lv=lm[id],rv=rm[id],lc=JSON.stringify(lv)===JSON.stringify(bv),rc=JSON.stringify(rv)===JSON.stringify(bv),chosen;
            if(bv&&(!lv||!rv)){
              // Match offline merge: an explicit deletion wins over a concurrent edit.
              chosen=undefined;
              var already=mergedHistory.some(function(x){return x.action==="__SYNC_TOMBSTONE__"&&x.type===key&&String(x.recordId)===id;});
              if(!already)mergedHistory.push({id:"tombstone:"+key+":"+id,action:"__SYNC_TOMBSTONE__",type:key,recordId:id,at:new Date().toISOString(),before:bv,after:null});
            }else if(lc)chosen=rv;else if(rc)chosen=lv;else if(!lv&&!rv)chosen=null;else if(!lv)chosen=rv;else if(!rv)chosen=lv;else{
              var lt=Date.parse(lv.updatedAt||"")||0,rt=Date.parse(rv.updatedAt||"")||0;
              chosen=rt>lt?rv:lv;
            }
            if(chosen)merged[key].push(chosen);
          });
        });
        ["month","preparerName","settings"].forEach(function(k){merged[k]=JSON.stringify(local[k])===JSON.stringify(base[k])?remote[k]:local[k];});
        merged.nextId=Math.max(Number(local.nextId)||1,Number(remote.nextId)||1);
        merged.history=mergedHistory.filter(function(x){return x.action==="__SYNC_TOMBSTONE__";}).concat(mergedHistory.filter(function(x){return x.action!=="__SYNC_TOMBSTONE__";}).slice(-500));
        return merged;
      }
      function cloudPayloadFromRemote(d){
        return {month:d.month||S.month,members:d.members,deposits:d.deposits,expenses:d.expenses,meals:d.meals,preparerName:d.preparerName||"",nextId:Number(d.nextId)||1,history:Array.isArray(d.history)?d.history:[],settings:Object.assign({},S.settings,d.settings||{})};
      }
      function applyCloudPayload(d,remoteRevision){
        if(!d||!Array.isArray(d.members)||!Array.isArray(d.meals)||!Array.isArray(d.expenses)||!Array.isArray(d.deposits))throw new Error("অনলাইন হিসাবের ডেটা সঠিক নয়");
        localStateLoadFailed=false;
        cloudApplyingRemote=true;
        S.month=d.month||S.month;S.members=d.members;S.deposits=d.deposits;S.expenses=d.expenses;S.meals=d.meals;S.dashboardSummary=d.dashboard&&typeof d.dashboard==="object"?d.dashboard:null;
        S.preparerName=d.preparerName||"";S.nextId=Number(d.nextId)||1;S.history=Array.isArray(d.history)?d.history:[];
        S.settings=Object.assign({},S.settings,d.settings||{});
        saveState();cloudApplyingRemote=false;lastCloudSnapshot=JSON.stringify(cloudPayload());
        if(S.cloudSession&&S.cloudSession.user)writeCloudBaseline(S.cloudSession.user.id,remoteRevision,lastCloudSnapshot);
      }
      async function syncLocalChangesNow(){
        if(!S.cloudReady||!S.cloudProfile||S.cloudProfile.status!=="active"||!window.MessCloud)return false;
        clearTimeout(cloudSyncTimer);
        var payload=JSON.parse(JSON.stringify(cloudPayload())),snapshot=JSON.stringify(payload);
        if(snapshot===lastCloudSnapshot)return false;
        cloudSyncInFlight++;
        try{
          var result=await window.MessCloud.pushState(payload);
          lastCloudSnapshot=snapshot;
          if(S.cloudSession&&S.cloudSession.user)writeCloudBaseline(S.cloudSession.user.id,result.revision,snapshot);
          recordCloudSuccess();
          return true;
        }finally{cloudSyncInFlight=Math.max(0,cloudSyncInFlight-1);}
      }
      function scheduleCloudSync(){
        if(cloudApplyingRemote||!S.cloudReady||!S.cloudProfile||S.cloudProfile.status!=="active"||!window.MessCloud)return;
        var payload=JSON.parse(JSON.stringify(cloudPayload())),snapshot=JSON.stringify(payload);if(snapshot===lastCloudSnapshot)return;
        clearTimeout(cloudSyncTimer);
        cloudSyncTimer=setTimeout(async function(){
          cloudSyncTimer=null;cloudSyncInFlight++;refreshGlobalSyncIndicator();
          try{
            var result=await window.MessCloud.pushState(payload);
            lastCloudSnapshot=snapshot;
            if(S.cloudSession&&S.cloudSession.user)writeCloudBaseline(S.cloudSession.user.id,result.revision,snapshot);
            recordCloudSuccess();var el=document.getElementById("cloud-sync-status");if(el)el.textContent="☁️ অনলাইনে সিঙ্ক হয়েছে";
            if(JSON.stringify(cloudPayload())!==lastCloudSnapshot)scheduleCloudSync();
          }catch(e){console.error("Cloud sync failed",e);var el=document.getElementById("cloud-sync-status");if(e.code==="SYNC_CONFLICT"){try{var userId=S.cloudSession&&S.cloudSession.user&&S.cloudSession.user.id,baseRecord=userId&&readCloudBaseline(userId),remote=e.latest||await window.MessCloud.pullState();if(baseRecord&&baseRecord.snapshot&&remote&&remote.data){var base=JSON.parse(baseRecord.snapshot),local=JSON.parse(snapshot),server=cloudPayloadFromRemote(remote.data),merged=mergeCloudSnapshots(base,local,server);applyCloudPayload(merged,remote.revision);var retry=await window.MessCloud.pushState(merged);lastCloudSnapshot=JSON.stringify(cloudPayload());writeCloudBaseline(userId,retry.revision,lastCloudSnapshot);recordCloudSuccess();if(el)el.textContent="☁️ পরিবর্তনগুলো স্বয়ংক্রিয়ভাবে Merge ও Sync হয়েছে";}else{await window.MessCloud.enqueuePendingState(cloudPayload(),true);if(el)el.textContent="⚠️ পুরোনো Sync ভিত্তি নেই—পরিবর্তন নিরাপদে অপেক্ষমাণ";}}catch(queueError){console.error("Automatic merge deferred",queueError);try{await window.MessCloud.enqueuePendingState(cloudPayload(),true);}catch(_){ }if(el)el.textContent="⚠️ পরিবর্তন অপেক্ষমাণ—Sync আবার চেষ্টা করুন";}}else{try{await window.MessCloud.enqueuePendingState(cloudPayload(),false);if(el)el.textContent="📴 অফলাইন পরিবর্তন ডিভাইসে সংরক্ষিত · Sync অপেক্ষমাণ";}catch(queueError){console.error("Offline queue failed",queueError);if(el)el.textContent="⚠️ সিঙ্ক হয়নি—ব্যাকআপ নিন";}}}
          finally{cloudSyncInFlight=Math.max(0,cloudSyncInFlight-1);refreshGlobalSyncIndicator();}
        },900);
        refreshGlobalSyncIndicator();
      }
      function cloudPanelHtml(){
        var cfg=window.MessCloud&&window.MessCloud.getConfig();
        if(!cfg)return '<section class="card stack-sm"><h2 class="sec">☁️ Admin / User ও Online Sync</h2><p class="small dim">অনলাইন সিস্টেম চালু করতে Supabase Project URL ও Publishable Key দিন। এগুলো Supabase Dashboard → Project Settings → API থেকে পাবেন।</p><label class="f" for="cloud-url">Project URL</label><input id="cloud-url" class="input" type="url" placeholder="https://your-project.supabase.co"><label class="f" for="cloud-key">Publishable / anon key</label><input id="cloud-key" class="input" type="password" autocomplete="off" placeholder="sb_publishable_..."><button class="btn cloud-action" data-mm-action="cloudConfigure">অনলাইন সংযোগ সেটআপ</button></section>';
        if(!S.cloudSession)return '<section class="login-shell"><div class="login-brand"><img class="login-logo" src="./icons/mess-logo.svg" alt="মেস ম্যানেজার লোগো"><div class="login-brand-copy"><span class="login-eyebrow">সহজ, স্বচ্ছ ও গোছানো হিসাব</span><h2>মেস ম্যানেজার</h2><p>আপনার মেসের হিসাব, এক জায়গায়</p></div></div><div class="login-divider"></div><h2 class="login-title">স্বাগতম</h2><p class="small dim login-subtitle">চালিয়ে যেতে আপনার অ্যাকাউন্টে প্রবেশ করুন অথবা নতুন অ্যাকাউন্ট তৈরি করুন।</p><label class="f" for="cloud-email">ইমেইল ঠিকানা</label><input id="cloud-email" class="input login-input" type="email" autocomplete="username" placeholder="name@example.com"><label class="f" for="cloud-password">পাসওয়ার্ড</label><input id="cloud-password" class="input login-input" type="password" autocomplete="current-password" placeholder="কমপক্ষে ৬ অক্ষর"><div class="login-actions"><button class="btn cloud-action" data-mm-action="cloudLogin">লগইন করুন</button><button class="btn-ghost cloud-action" data-mm-action="cloudSignup">নতুন অ্যাকাউন্ট</button></div><button class="login-reset cloud-action" data-mm-action="cloudResetPassword">পাসওয়ার্ড ভুলে গেছেন?</button><p class="login-footnote">নিরাপদ অনলাইন সিঙ্ক · Admin ও User অ্যাকাউন্ট</p></section>';
        var p=S.cloudProfile;
        if(!p)return '<section class="card stack-sm"><h2 class="sec">☁️ Online Account</h2><p class="err">অ্যাকাউন্টের অনুমতি যাচাই করা যাচ্ছে না।</p><button class="btn cloud-action" data-mm-action="cloudLogout">Logout</button></section>';
        if(p.status!=="active")return '<section class="card stack-sm"><h2 class="sec">☁️ অ্যাকাউন্ট অনুমোদনের অপেক্ষায়</h2><p>'+esc(p.email)+'</p><p class="small dim">Admin আপনার অ্যাকাউন্ট Active করলে একই ইমেইল দিয়ে আবার Login করুন।</p><button class="btn cloud-action" data-mm-action="cloudLogout">Logout</button></section>';
        var role=p.role==="admin"?"Admin":"User";
        var html='<section class="card stack-sm"><h2 class="sec">☁️ অনলাইন সিঙ্ক</h2><p><strong>'+esc(p.email)+'</strong> · '+role+'</p><p id="cloud-sync-status" class="small dim">☁️ স্বয়ংক্রিয় Sync চালু</p><div class="settings-stat"><span>ইন্টারনেট</span><strong id="cloud-network-state">যাচাই হচ্ছে…</strong></div><div class="settings-stat"><span>Sync অবস্থা</span><strong id="cloud-pending-state">যাচাই হচ্ছে…</strong></div><div class="settings-stat"><span>সর্বশেষ Sync</span><strong id="cloud-last-sync">এখনও সফল সিঙ্ক নেই</strong></div><div class="grid2"><button class="btn-ghost cloud-action" data-mm-action="cloudRefresh">এখন Sync করুন</button><button class="btn-ghost cloud-action" data-mm-action="cloudLogout">Logout</button></div>';
        if(p.role==="admin"){
          html+='<p class="small dim">শুধু প্রথমবার এই ডিভাইসের পুরোনো Local হিসাব অনলাইনে তুলতে Import প্রয়োজন। আগে Online-এ তথ্য থাকলে Import করবেন না।</p><button class="btn-ghost cloud-action" data-mm-action="cloudImportLocal">প্রথমবারের Local হিসাব Import</button><button class="btn-ghost cloud-action" data-mm-action="cloudLoadUsers">User Account পরিচালনা</button>';
          if(cloudUsersCache.length)html+='<div class="cloud-users">'+cloudUsersCache.map(function(u){return '<div class="cloud-user"><div class="meta"><strong>'+esc(u.name||"নাম দেওয়া হয়নি")+'</strong><div class="small dim">'+esc(u.phone||"মোবাইল দেওয়া হয়নি")+' · '+esc(u.email)+'</div><div class="small dim">'+esc(u.role)+' · '+esc(u.status)+'</div></div><select class="input" aria-label="Role" data-mm-action="cloudSetUser" data-mm-user-id="' + esc(u.user_id) + '" data-mm-field="role" '+(u.user_id===p.user_id?'disabled':'')+'><option value="user"'+(u.role==="user"?" selected":"")+'>User</option><option value="admin"'+(u.role==="admin"?" selected":"")+'>Admin</option></select><select class="input" aria-label="Status" data-mm-action="cloudSetUser" data-mm-user-id="' + esc(u.user_id) + '" data-mm-field="status" '+(u.user_id===p.user_id?'disabled':'')+'><option value="pending"'+(u.status==="pending"?" selected":"")+'>Pending</option><option value="active"'+(u.status==="active"?" selected":"")+'>Active</option><option value="disabled"'+(u.status==="disabled"?" selected":"")+'>Disabled</option></select><button class="btn-ghost cloud-action" type="button" data-mm-action="cloudOpenPermissions" data-mm-user-id="' + esc(u.user_id) + '">অনুমতি</button></div>';}).join("")+'</div>'+cloudPermissionEditorHtml();
        }else html+='<p class="small dim">আপনি নিজের যোগ করা তথ্য সম্পাদনা করতে পারবেন। অন্যের তথ্য ও মেসের গুরুত্বপূর্ণ সেটিংস সুরক্ষিত থাকবে।</p>';
        return html+'</section>';
      }
      async function refreshCloudDashboard(){
        var network=document.getElementById("cloud-network-state"),pendingEl=document.getElementById("cloud-pending-state"),lastEl=document.getElementById("cloud-last-sync");
        if(network)network.textContent=navigator.onLine?"অনলাইন":"অফলাইন";
        if(!S.cloudProfile)return;
        var key="mess-manager-last-successful-sync:"+S.cloudProfile.user_id;
        try{
          if(navigator.onLine&&window.MessCloud){
            var info=await window.MessCloud.getPendingSyncInfo();
            if(pendingEl)pendingEl.textContent=info.corrupt?"তথ্য পড়া যায়নি":info.pending?"১টি · স্বয়ংক্রিয় Sync অপেক্ষমাণ":"নেই";
          }else if(pendingEl)pendingEl.textContent="ইন্টারনেট এলে স্বয়ংক্রিয় Sync হবে";
        }catch(error){if(pendingEl)pendingEl.textContent="যাচাই করা যায়নি";}
        var saved=null;try{saved=localStorage.getItem(key)}catch(_){}
        if(lastEl)lastEl.textContent=saved?new Date(saved).toLocaleString("bn-BD"):"এখনও সফল সিঙ্ক রেকর্ড নেই";
      }
      async function refreshGlobalSyncIndicator(){
        var wrap=$("global-sync-indicator"),primary=$("global-sync-primary"),detail=$("global-sync-detail");
        if(!wrap||!primary||!detail)return;
        var profile=S.cloudProfile,userId=profile&&profile.user_id;
        if(!S.cloudSession||!profile||profile.status!=="active"||!userId){wrap.hidden=true;return;}
        var online=navigator.onLine,info={pending:false,count:0};
        if(window.MessCloud){try{info=await window.MessCloud.getPendingSyncInfo();}catch(error){info={pending:true,count:1,corrupt:true};}}
        if(!S.cloudProfile||S.cloudProfile.user_id!==userId)return;
        var saved=null;try{saved=localStorage.getItem("mess-manager-last-successful-sync:"+userId)}catch(_){}
        var state="online",label="অনলাইন · Sync প্রস্তুত",extra="সর্বশেষ Sync: "+(saved?new Date(saved).toLocaleString("bn-BD"):"এখনও সফল Sync নেই");
        if(!online){state="offline";label="অফলাইন";extra=info.pending?"১টি পরিবর্তনের Snapshot ডিভাইসে সংরক্ষিত":"ইন্টারনেট এলে পরিবর্তন স্বয়ংক্রিয়ভাবে Sync হবে";}
        else if(info.corrupt){state="pending";label="Sync তথ্য যাচাই করা যাচ্ছে না";extra="ডিভাইসের পরিবর্তন অক্ষত রাখুন এবং ব্যাকআপ নিন";}
        else if(info.pending){state="pending";label="১টি পরিবর্তনের Snapshot অপেক্ষমাণ";extra=info.blocked?"স্বয়ংক্রিয় Sync-এর জন্য পুনরায় চেষ্টা হবে":"ইন্টারনেট সংযোগে স্বয়ংক্রিয় Sync হবে";}
        else if(cloudSyncInFlight||cloudSyncTimer){state="syncing";label="পরিবর্তন Sync হচ্ছে";extra="সর্বশেষ Sync: "+(saved?new Date(saved).toLocaleString("bn-BD"):"এখনও সফল Sync নেই");}
        wrap.dataset.state=state;primary.textContent=label;detail.textContent=extra;wrap.hidden=false;
      }
      function recordCloudSuccess(){
        try{if(S.cloudProfile&&S.cloudProfile.user_id)localStorage.setItem("mess-manager-last-successful-sync:"+S.cloudProfile.user_id,new Date().toISOString())}catch(_){}
        refreshCloudDashboard();refreshGlobalSyncIndicator();
      }
      function cloudGateHtml(){
        if(!S.cloudSession)return cloudPanelHtml();
        var p=S.cloudProfile;
        if(!p)return '<section class="card stack-sm"><h2 class="sec">অ্যাকাউন্ট যাচাই</h2><p class="err">প্রোফাইল তথ্য আনা যাচ্ছে না। Logout করে আবার Login করুন।</p><button class="btn cloud-action" data-mm-action="cloudLogout">Logout</button></section>';
        if(!p.name||!p.phone)return '<section class="card stack-sm"><h2 class="sec">সদস্যের পরিচিতি সম্পূর্ণ করুন</h2><p class="small dim">নাম ও মোবাইল নম্বর যোগ করুন। প্রোফাইল ছবি দিতে ছবির জায়গায় চাপ দিন।</p><div class="my-profile-card">'+profilePhotoPickerHtml(p)+'</div>'+profileEditFields(p,true)+'</section>';
        if(p.status!=="active")return '<section class="card stack-sm"><h2 class="sec">অনুমোদনের অপেক্ষায়</h2><p>'+esc(p.name)+' · '+esc(p.phone)+'</p><p class="small dim">Admin আপনার অ্যাকাউন্ট Active করলে অ্যাপ ব্যবহার করতে পারবেন।</p><button class="btn cloud-action" data-mm-action="cloudLogout">Logout</button></section>';
        return '<section class="card stack-sm"><h2 class="sec">প্রোফাইল সম্পূর্ণ হয়েছে</h2><p>'+esc(p.name)+' · '+esc(p.phone)+'</p><p class="small dim">অ্যাকাউন্ট লোড হচ্ছে…</p></section>';
      }
      var pendingProfilePhotoFile=null, pendingProfilePhotoPreview=null;
      function profilePhotoPickerHtml(p){
        var image=pendingProfilePhotoPreview||p.profile_image;
        var initial=esc((p.name||p.email||"U").slice(0,1).toUpperCase());
        return '<label class="profile-avatar-picker" role="button" tabindex="0" aria-label="প্রোফাইল ছবি পরিবর্তন করুন" title="প্রোফাইল ছবি পরিবর্তন করুন">'+(image?'<img class="profile-avatar" src="'+esc(image)+'" alt="প্রোফাইল ছবির Preview">':'<span class="profile-avatar profile-avatar-fallback">'+initial+'</span>')+'<input type="file" accept="image/jpeg,image/png,image/webp" data-mm-action="previewMyProfilePhoto"></label>'+
          (pendingProfilePhotoFile?'<div class="profile-preview-actions"><button class="btn cloud-action" type="button" data-mm-action="uploadMyProfilePhoto">এই ছবি আপলোড করুন</button><button class="btn-ghost" type="button" data-mm-action="cancelProfilePhotoPreview">বাতিল</button></div>':'<p class="small dim">ছবি Preview বা পরিবর্তন করতে ছবিতে চাপ দিন</p>');
      }
      function previewMyProfilePhoto(input){
        var file=input.files&&input.files[0];input.value="";
        if(!file)return;
        if(!/^image\/(jpeg|png|webp)$/.test(file.type)){showToast("JPG, PNG বা WebP ছবি নির্বাচন করুন");return;}
        if(file.size>5*1024*1024){showToast("ছবির আকার ৫ MB-এর কম হতে হবে");return;}
        pendingProfilePhotoFile=file;
        var reader=new FileReader();
        reader.onload=function(){pendingProfilePhotoPreview=String(reader.result||"");render();};
        reader.onerror=function(){pendingProfilePhotoFile=null;pendingProfilePhotoPreview=null;showToast("ছবির Preview তৈরি করা যায়নি");};
        reader.readAsDataURL(file);
      }
      function cancelProfilePhotoPreview(){pendingProfilePhotoFile=null;pendingProfilePhotoPreview=null;render();}
      async function uploadMyProfilePhoto(){
        if(!pendingProfilePhotoFile||!S.cloudProfile)return;
        try{
          var button=document.querySelector(".profile-preview-actions .btn");
          if(button){button.disabled=true;button.textContent="আপলোড হচ্ছে…";}
          var url=await window.MessCloud.uploadProfileImage(pendingProfilePhotoFile);
          await window.MessCloud.updateProfile(S.cloudProfile.user_id,{profile_image:url});
          S.cloudProfile=await window.MessCloud.getMyProfile();
          pendingProfilePhotoFile=null;pendingProfilePhotoPreview=null;
          render();showToast("প্রোফাইল ছবি আপলোড হয়েছে ✓");
        }catch(error){console.error("Profile image upload failed",error);showToast(error.message||"ছবি আপলোড হয়নি");var button=document.querySelector(".profile-preview-actions .btn");if(button){button.disabled=false;button.textContent="এই ছবি আপলোড করুন";}}
      }
      function profileEditFields(p,firstTime){
        p=p||S.cloudProfile||{};
        return '<div class="profile-form"><label class="f" for="my-profile-name">সদস্যের পূর্ণ নাম</label><input id="my-profile-name" class="input profile-input" maxlength="80" value="'+esc(p.name||"")+'" placeholder="আপনার নাম"><label class="f" for="my-profile-phone">মোবাইল নম্বর</label><input id="my-profile-phone" class="input profile-input" type="tel" maxlength="20" value="'+esc(p.phone||"")+'" placeholder="01XXXXXXXXX"><button class="btn profile-action" data-mm-action="cloudSaveMyProfile" data-mm-first-time="' + (!!firstTime ? "true" : "false") + '">'+(firstTime?'প্রোফাইল সংরক্ষণ':'পরিবর্তন সংরক্ষণ')+'</button>'+(firstTime?'<button class="btn-ghost cloud-action" data-mm-action="cloudLogout">Logout</button>':'')+'</div>';
      }
      function myProfileHtml(){
        var p=S.cloudProfile;if(!p)return '<section class="card"><p>প্রোফাইল লোড হচ্ছে…</p></section>';
        return '<div class="stack"><section class="card my-profile-card">'+profilePhotoPickerHtml(p)+'<h2 class="sec">'+esc(p.name||'নাম যোগ করুন')+'</h2><p class="small dim profile-email">'+esc(p.email)+'</p><p class="small dim">'+(p.role==='admin'?'Admin':'User')+' · '+(p.status==='active'?'সক্রিয়':'অনুমোদনের অপেক্ষায়')+'</p></section><section class="card stack-sm"><h2 class="sec">👤 আমার পরিচিতি</h2>'+profileEditFields(p,false)+'</section><section class="card stack-sm"><button class="btn-ghost cloud-action" data-mm-action="cloudLogout">এই অ্যাকাউন্ট থেকে Logout</button></section></div>';
      }
      async function cloudSaveMyProfile(firstTime){
        var button=document.querySelector("#app .profile-action");
        try{
          var name=document.getElementById("my-profile-name").value.trim();
          var phone=document.getElementById("my-profile-phone").value.trim();
          if(name.length<2)throw new Error("সদস্যের পূর্ণ নাম লিখুন");
          if(!/^[0-9+() -]{8,20}$/.test(phone))throw new Error("সঠিক মোবাইল নম্বর লিখুন");
          if(button){button.disabled=true;button.textContent="সংরক্ষণ হচ্ছে…";}
          var changes={name:name,phone:phone};
          await window.MessCloud.updateProfile(S.cloudProfile.user_id,changes);
          S.cloudSession=await window.MessCloud.getSession();
          S.cloudProfile=await window.MessCloud.getMyProfile();
          if(S.cloudProfile.status==="active"&&S.cloudProfile.name&&S.cloudProfile.phone){
            await cloudAfterLogin();S.tab=firstTime?"home":"my-profile";render();showToast("প্রোফাইল সংরক্ষণ হয়েছে ✓");
          }else{render();showToast("প্রোফাইল সংরক্ষিত। Admin অনুমোদনের অপেক্ষায় আছেন।");}
        }catch(e){
          console.error("Profile update failed",e);showToast(e.message||"প্রোফাইল সংরক্ষণ হয়নি");
          var b=document.querySelector("#app .profile-action");if(b){b.disabled=false;b.textContent=firstTime?"প্রোফাইল সংরক্ষণ":"পরিবর্তন সংরক্ষণ";}
        }
      }
      async function cloudSaveProfile(){
        var button=document.querySelector("#app .cloud-action");
        try{
          var name=document.getElementById("profile-name").value.trim();
          var phone=document.getElementById("profile-phone").value.trim();
          if(name.length<2)throw new Error("সদস্যের পূর্ণ নাম লিখুন");
          if(!/^[0-9+() -]{8,20}$/.test(phone))throw new Error("সঠিক মোবাইল নম্বর লিখুন");
          if(button){button.disabled=true;button.textContent="সংরক্ষণ হচ্ছে…";}
          var userId=S.cloudProfile&&S.cloudProfile.user_id;
          if(!userId)throw new Error("অ্যাকাউন্টের পরিচয় পাওয়া যায়নি। আবার Login করুন।");
          await window.MessCloud.updateProfile(userId,{name:name,phone:phone});
          // Read the saved row again so the gate uses the database's actual role/status.
          S.cloudSession=await window.MessCloud.getSession();
          S.cloudProfile=await window.MessCloud.getMyProfile();
          render();
          if(S.cloudProfile&&S.cloudProfile.status==="active"){
            showToast("প্রোফাইল সংরক্ষিত হয়েছে — অ্যাপ চালু হচ্ছে");
            try{await cloudAfterLogin();}
            catch(syncError){
              console.error("Profile saved; initial sync failed",syncError);
              S.cloudSession=await window.MessCloud.getSession();
              S.cloudProfile=await window.MessCloud.getMyProfile();
              render();
              showToast("প্রোফাইল সংরক্ষিত। অনলাইন হিসাব লোড হয়নি—ইন্টারনেট পরীক্ষা করে সেটিংস থেকে আবার Sync করুন।");
            }
          }else{
            render();
            showToast("প্রোফাইল সংরক্ষিত। Admin অনুমোদন দিলে অ্যাপ ব্যবহার করতে পারবেন।");
          }
        }catch(e){
          console.error("Profile save failed",e);
          showToast(e.message||"প্রোফাইল সংরক্ষণ হয়নি");
          var current=document.querySelector("#app .cloud-action");
          if(current){current.disabled=false;current.textContent="প্রোফাইল সংরক্ষণ";}
        }
      }
      function cloudConfigure(){
        try{window.MessCloud.configure(document.getElementById("cloud-url").value,document.getElementById("cloud-key").value);render();showToast("Supabase সংযোগ সেটআপ হয়েছে");}
        catch(e){showToast(e.message||"সংযোগ সেটআপ হয়নি");}
      }
      async function cloudLogin(){
        var button=document.querySelector("#app .cloud-action");
        try{
          var email=document.getElementById("cloud-email").value,password=document.getElementById("cloud-password").value;
          if(button){button.disabled=true;button.textContent="Login হচ্ছে…";}
          await window.MessCloud.signIn(email,password);
          await cloudAfterLogin();
          showToast("Login সফল");
        }catch(e){
          console.error("Cloud login failed",e);
          try{
            S.cloudSession=await window.MessCloud.getSession();
            S.cloudProfile=S.cloudSession?await window.MessCloud.getMyProfile():null;
          }catch(profileError){console.warn("Could not restore session after login error",profileError);}
          render();
          showToast(e.message||"Login করা যায়নি");
        }finally{
          var current=document.querySelector("#app .cloud-action");
          if(current){current.disabled=false;current.textContent="Login";}
        }
      }
      async function cloudSignup(){
        try{var email=document.getElementById("cloud-email").value,password=document.getElementById("cloud-password").value;if(password.length<6)throw new Error("Password কমপক্ষে ৬ অক্ষরের হতে হবে");var d=await window.MessCloud.signUp(email,password);if(d.session){await cloudAfterLogin();showToast("অ্যাকাউন্ট তৈরি হয়েছে; Admin অনুমোদন প্রয়োজন");}else showToast("অ্যাকাউন্ট তৈরি হয়েছে। ইমেইল Confirm করে Login করুন।");render();}
        catch(e){showToast(e.message||"অ্যাকাউন্ট তৈরি হয়নি");}
      }
      async function cloudResetPassword(){try{var email=document.getElementById("cloud-email").value;if(!email)throw new Error("আগে Email লিখুন");await window.MessCloud.resetPassword(email);showToast("Password reset ইমেইল পাঠানো হয়েছে");}catch(e){showToast(e.message||"Reset ইমেইল পাঠানো যায়নি");}}
      var cloudOfflineMode=false,cloudOnlineRestoreInFlight=false;
      function restoreCachedCloudSession(session){
        var userId=session&&session.user&&session.user.id;if(!userId)return false;
        try{
          if(localStorage.getItem(CLOUD_OWNER_KEY)!==userId)return false;
          var profile=JSON.parse(localStorage.getItem("mess-manager-offline-profile-v1:"+userId)||"null");
          var permissions=JSON.parse(localStorage.getItem("mess-manager-offline-permissions-v1:"+userId)||"null");
          if(!profile||profile.user_id!==userId||profile.status!=="active"||!profile.name||!profile.phone||!permissions||typeof permissions!=="object")return false;
          S.cloudSession=session;S.cloudProfile=profile;cloudPermissionCache=permissions;S.cloudReady=true;cloudOfflineMode=true;lastCloudSnapshot=null;
          return true;
        }catch(error){console.warn("Offline account restore unavailable",error);return false;}
      }
      async function cloudAfterLogin(){
        S.cloudSession=await window.MessCloud.getSession();S.cloudProfile=await window.MessCloud.getMyProfile();S.cloudReady=false;cloudPermissionCache=await window.MessCloud.getMyPermissions();
        if(S.cloudSession&&S.cloudSession.user){try{localStorage.setItem("mess-manager-offline-profile-v1:"+S.cloudSession.user.id,JSON.stringify(S.cloudProfile));localStorage.setItem("mess-manager-offline-permissions-v1:"+S.cloudSession.user.id,JSON.stringify(cloudPermissionCache));}catch(cacheError){console.warn("Offline account cache could not be saved",cacheError)}}
        cloudOfflineMode=false;
        if(S.cloudProfile&&S.cloudProfile.status==="active"&&S.cloudProfile.name&&S.cloudProfile.phone){
          var pending=await window.MessCloud.getPendingSyncInfo();
          var remote=await window.MessCloud.pullState();
          var userId=S.cloudSession&&S.cloudSession.user&&S.cloudSession.user.id;
          var baseline=userId?readCloudBaseline(userId):null;
          var localOwner=localStorage.getItem(CLOUD_OWNER_KEY);
          var localSnapshot=JSON.stringify(cloudPayload());
          if(pending.pending){
            try{
              var queued=await window.MessCloud.flushPendingState(localOwner===userId?cloudPayload():null);
              if(queued.synced){
                remote=await window.MessCloud.pullState();
                if(remote.data&&Array.isArray(remote.data.members)){applyCloudPayload(remote.data,remote.revision);S.cloudReady=true;showToast("📶 অপেক্ষমাণ অফলাইন পরিবর্তন Sync হয়েছে ✓");}
              }else{S.cloudReady=true;showToast("অফলাইন পরিবর্তন নিরাপদে রাখা হয়েছে—ইন্টারনেট এলে স্বয়ংক্রিয় Sync হবে");}
            }catch(queueError){S.cloudReady=true;console.warn("Pending offline sync deferred for automatic retry",queueError);showToast("অফলাইন পরিবর্তন ডিভাইসে নিরাপদে রাখা হয়েছে—স্বয়ংক্রিয় Sync আবার চেষ্টা করবে");}
          }else if(remote.data&&Array.isArray(remote.data.members)){
            if(userId&&localOwner===userId&&baseline&&cloudSnapshotHash(localSnapshot)!==baseline.hash){
              if(Number(remote.revision)===Number(baseline.revision)){
                try{
                  var recovered=await window.MessCloud.pushState(JSON.parse(JSON.stringify(cloudPayload())));
                  remote=await window.MessCloud.pullState();
                  if(remote.data&&Array.isArray(remote.data.members)){applyCloudPayload(remote.data,remote.revision);S.cloudReady=true;showToast("📶 Refresh-এর আগের পরিবর্তন উদ্ধার করে Sync করা হয়েছে ✓");}
                }catch(recoveryError){
                  S.cloudReady=true;
                  try{await window.MessCloud.enqueuePendingState(cloudPayload(),true);}catch(queueError){console.error("Refresh recovery snapshot save failed",queueError);}
                  console.warn("Local changes queued for automatic merge retry",recoveryError);
                  showToast("⚠️ স্থানীয় পরিবর্তন নিরাপদে রাখা হয়েছে—স্বয়ংক্রিয়ভাবে সমন্বয় করা হবে");
                }
              }else{
                var remoteSnapshot=JSON.stringify(cloudPayloadFromRemote(remote.data));
                if(cloudSnapshotHash(localSnapshot)===cloudSnapshotHash(remoteSnapshot)){
                  applyCloudPayload(remote.data,remote.revision);S.cloudReady=true;
                  showToast("📶 আগের Sync সফল হয়েছিল—সার্ভারের সর্বশেষ হিসাব মিলিয়ে নেওয়া হয়েছে ✓");
                }else{
                  S.cloudReady=true;
                  try{await window.MessCloud.enqueuePendingState(cloudPayload(),true);}catch(queueError){console.error("Refresh conflict snapshot save failed",queueError);}
                  showToast("⚠️ Refresh-এর আগের পরিবর্তন নিরাপদে Queue-তে রাখা হয়েছে—স্বয়ংক্রিয়ভাবে Merge চেষ্টা হবে");
                }
              }
            }else{applyCloudPayload(remote.data,remote.revision);S.cloudReady=true;}
          }
          if(S.cloudProfile.role==="admin"&&S.cloudReady){try{var profiles=await window.MessCloud.listProfiles();cloudUsersCache=profiles;syncCloudProfilesToMembers(profiles);}catch(profileError){console.warn("Member profiles could not be synchronized",profileError);}}
          if(S.cloudReady)window.MessCloud.subscribe(function(row){
            if(!row.data||!Array.isArray(row.data.members))return;
            if(cloudSyncInFlight>0)return;
            if(JSON.stringify(cloudPayload())!==lastCloudSnapshot){
              var uid=S.cloudSession&&S.cloudSession.user&&S.cloudSession.user.id,baseRecord=uid&&readCloudBaseline(uid);
              if(baseRecord&&baseRecord.snapshot){
                try{
                  var merged=mergeCloudSnapshots(JSON.parse(baseRecord.snapshot),cloudPayload(),cloudPayloadFromRemote(row.data));
                  applyCloudPayload(merged,row.revision);S.cloudReady=true;scheduleCloudSync();
                  showToast("অন্য ডিভাইসের পরিবর্তনের সঙ্গে আপনার পরিবর্তন স্বয়ংক্রিয়ভাবে Merge হচ্ছে");return;
                }catch(mergeError){console.warn("Realtime auto-merge deferred",mergeError);}
              }
              S.cloudReady=true;
              window.MessCloud.enqueuePendingState(cloudPayload(),true).catch(function(error){console.error("Realtime auto-merge queue failed",error);});
              render();showToast("অন্য ডিভাইসের পরিবর্তন পাওয়া গেছে—আপনার তথ্য Queue-তে রেখে স্বয়ংক্রিয় Sync চেষ্টা হবে");return;
            }
            applyCloudPayload(row.data,row.revision);render();showToast("☁️ অন্য Admin-এর পরিবর্তন Sync হয়েছে");
          });
        }
        render();
      }
      async function cloudLogout(){
        clearTimeout(cloudSyncTimer);
        try{await window.MessCloud.signOut();}
        catch(e){console.error("Local logout cleanup",e);}
        finally{
          S.cloudSession=null;S.cloudProfile=null;S.cloudReady=false;cloudPermissionCache={};
          lastCloudSnapshot=null;cloudUsersCache=[];
          render();
        }
        showToast("Logout হয়েছে। এখন অন্য অ্যাকাউন্টে প্রবেশ করুন।");
      }
      function cloudForgetConfig(){if(!confirm("এই ডিভাইসের Supabase সংযোগ তথ্য মুছবেন?"))return;localStorage.removeItem("mess-manager-cloud-config-v1");S.cloudSession=null;S.cloudProfile=null;render();}
      async function cloudRefresh(){try{var queued=await window.MessCloud.flushPendingState(cloudPayload());if(queued.synced){var synced=await window.MessCloud.pullState();if(synced.data&&Array.isArray(synced.data.members))applyCloudPayload(synced.data,synced.revision);S.cloudReady=true;render();showToast("অপেক্ষমাণ পরিবর্তন স্বয়ংক্রিয়ভাবে Sync হয়েছে ✓");return;}await syncLocalChangesNow();var remote=await window.MessCloud.pullState();if(remote.data&&Array.isArray(remote.data.members)){applyCloudPayload(remote.data,remote.revision);S.cloudReady=true;}render();showToast("সর্বশেষ অনলাইন হিসাব লোড হয়েছে");}catch(e){console.warn("Refresh preserved local changes",e);S.cloudReady=true;render();showToast("পরিবর্তন ডিভাইসে নিরাপদে আছে—ইন্টারনেট স্থিতিশীল হলে স্বয়ংক্রিয় Sync হবে");}}
      async function cloudImportLocal(){if(!confirm("এই ডিভাইসের সব সদস্য, মিল, জমা, খরচ ও ইতিহাস অনলাইন ডেটা দিয়ে প্রতিস্থাপন করবেন? আগে অন্য ডিভাইসের হিসাব থাকলে তা ওভাররাইট হতে পারে।"))return;try{var imported=JSON.parse(JSON.stringify(cloudPayload()));var importedResult=await window.MessCloud.pushState(imported);S.cloudNeedsImport=false;S.cloudReady=true;lastCloudSnapshot=JSON.stringify(imported);if(S.cloudSession&&S.cloudSession.user)writeCloudBaseline(S.cloudSession.user.id,importedResult.revision,lastCloudSnapshot);recordCloudSuccess();render();showToast("এই ডিভাইসের হিসাব Online-এ Import হয়েছে ✓");}catch(e){showToast(e.message||"Import হয়নি");}}
      function syncCloudProfilesToMembers(profiles){
        // Signup creates an account, never a mess member. Only an explicit,
        // pre-existing cloudUserId link may refresh a member's profile fields.
        // Phone-number matching is intentionally forbidden: a deleted member
        // must not be silently re-linked or appear again after a new signup.
        (profiles||[]).filter(function(p){return p.status==="active"&&p.name&&p.phone;}).forEach(function(p){
          var m=S.members.find(function(x){return x.cloudUserId===p.user_id;});
          if(m){m.name=p.name;m.phone=p.phone;if(p.profile_image)m.photo=p.profile_image;}
        });
        saveState();
      }
      var cloudPermissionTarget=null,cloudPermissionValues={};
      var cloudPermissionCatalog=[
        ["dashboard_view","ড্যাশবোর্ড দেখা"],["members_view","সদস্য তালিকা দেখা"],["members_manage","সদস্য যোগ/সম্পাদনা"],
        ["meals_view","মিল দেখা"],["meals_add","মিল যোগ"],["meals_edit","মিল সম্পাদনা"],["meals_delete","মিল মুছে ফেলা"],
        ["deposits_view","জমা দেখা"],["deposits_add","জমা যোগ"],["deposits_edit","জমা সম্পাদনা"],["deposits_delete","জমা মুছে ফেলা"],
        ["expenses_view","খরচ দেখা"],["expenses_add","খরচ যোগ"],["expenses_edit","খরচ সম্পাদনা"],["expenses_delete","খরচ মুছে ফেলা"],
        ["reports_view","রিপোর্ট দেখা"],["backup_export","ব্যাকআপ নেওয়া"],["backup_restore","ব্যাকআপ Restore"],
        ["settings_manage","সেটিংস পরিচালনা"]
      ];
      function cloudPermissionEditorHtml(){
        if(!cloudPermissionTarget)return "";
        var u=cloudUsersCache.find(function(x){return x.user_id===cloudPermissionTarget;});if(!u)return "";
        return '<section class="card stack-sm"><h3 class="sec">🔐 '+esc(u.name||u.email)+' — অনুমতি</h3>'+
          '<p class="small dim">প্রতিটি অনুমতি UI ও Database—দুই জায়গাতেই যাচাই হয়। সদস্য মুছে ফেলা ও Backup Restore শুধু Admin করতে পারবেন। দেখা ও পরিবর্তনের অনুমতি আলাদাভাবে নিয়ন্ত্রণ করা যায়।</p>'+
          '<div class="stack-sm">'+cloudPermissionCatalog.map(function(item){var adminOnly=item[0]==="backup_restore";return '<label class="row mm-style-eyd8w6"><span>'+item[1]+(adminOnly?' <small class="dim">(শুধু Admin)</small>':'')+'</span><input type="checkbox" data-cloud-permission="'+item[0]+'" '+(!adminOnly&&cloudPermissionValues[item[0]]===true?'checked':'')+(adminOnly?' disabled':'')+'></label>';}).join("")+'</div>'+
          '<div class="row"><button class="btn cloud-action" data-mm-action="cloudSavePermissions">অনুমতি সংরক্ষণ</button><button class="btn-ghost cloud-action" data-mm-action="cloudClosePermissions">বন্ধ করুন</button></div></section>';
      }
      async function cloudOpenPermissions(userId){
        if(!S.cloudProfile||S.cloudProfile.role!=="admin"||S.cloudProfile.status!=="active")return;
        cloudPermissionTarget=userId;cloudPermissionValues={};
        try{var row=await window.MessCloud.getUserPermissions(userId);cloudPermissionValues=row.permissions||{};render();}
        catch(e){cloudPermissionTarget=null;showToast("Permission table পড়া যায়নি। SQL migration প্রয়োগ হয়েছে কি না দেখুন: "+(e.message||""));return;}
      }
      function cloudClosePermissions(){cloudPermissionTarget=null;cloudPermissionValues={};render();}
      async function cloudSavePermissions(){
        if(!cloudPermissionTarget)return;
        var values={};document.querySelectorAll("[data-cloud-permission]:not(:disabled)").forEach(function(el){values[el.getAttribute("data-cloud-permission")]=!!el.checked;});
        try{await window.MessCloud.setUserPermissions(cloudPermissionTarget,values);cloudPermissionValues=values;showToast("অনুমতি সংরক্ষিত হয়েছে ✓");render();}
        catch(e){showToast("অনুমতি সংরক্ষণ হয়নি: "+(e.message||"SQL migration পরীক্ষা করুন"));}
      }
      async function cloudLoadUsers(){if(!S.cloudProfile||S.cloudProfile.role!=="admin"||S.cloudProfile.status!=="active"){showToast("শুধু সক্রিয় Admin সদস্যদের অ্যাকাউন্ট পরিচালনা করতে পারবেন");return;}try{cloudUsersCache=await window.MessCloud.listProfiles();syncCloudProfilesToMembers(cloudUsersCache);render();showToast("সদস্যদের প্রোফাইল তালিকা আপডেট হয়েছে");}catch(e){showToast(e.message||"User তালিকা আনা যায়নি");}}
      async function cloudSetUser(id,field,value){
        if(!S.cloudProfile||S.cloudProfile.role!=="admin"||S.cloudProfile.status!=="active"){showToast("শুধু সক্রিয় Admin অ্যাকাউন্ট পরিবর্তন করতে পারবেন");return;}
        if(field!=="role"&&field!=="status")return;
        try{
          var change={};change[field]=value;
          await window.MessCloud.updateProfile(id,change);
          cloudUsersCache=await window.MessCloud.listProfiles();
          render();
          showToast(field==="role"?"অ্যাকাউন্টের Role পরিবর্তন হয়েছে ✓":"অ্যাকাউন্টের Status পরিবর্তন হয়েছে ✓");
        }catch(e){
          console.error("User management update failed",e);
          cloudUsersCache=await window.MessCloud.listProfiles().catch(function(){return cloudUsersCache;});
          render();
          showToast(e.message||"User permission আপডেট হয়নি");
        }
      }
      function settingsHtml() {
        var st=S.settings;
        var canRestore=!S.cloudSession||(S.cloudProfile&&S.cloudProfile.role==="admin"&&S.cloudProfile.status==="active");
        return '<div class="stack">'+
          (cloudHasPermission("settings_manage") ? '<section class="card stack-sm"><h2 class="sec">⚙️ সাধারণ সেটিংস</h2><label class="f" for="pref-mess-name">মেসের নাম</label><input id="pref-mess-name" class="input" maxlength="50" value="'+esc(st.messName)+'" placeholder="মেসের নাম"><button class="btn" data-mm-action="saveMessName">নাম সংরক্ষণ করুন</button><label class="f" for="pref-theme">অ্যাপের থিম</label><select id="pref-theme" class="input" data-mm-action="updateSetting" data-mm-setting="theme"><option value="system"'+(st.theme==="system"?" selected":"")+'>ফোনের থিম অনুযায়ী</option><option value="light"'+(st.theme==="light"?" selected":"")+'>লাইট থিম</option><option value="dark"'+(st.theme==="dark"?" selected":"")+'>ডার্ক থিম</option></select></section>' : '')+
          (cloudHasPermission("backup_export") ? '<details class="card stack-sm"><summary class="sec">💾 ব্যাকআপ</summary><p class="small dim">নিজের ডিভাইসে নিয়মিত ব্যাকআপ রাখুন।</p><button class="btn" data-mm-action="saveBackupToDevice">📥 ফোনে ব্যাকআপ সংরক্ষণ</button><button class="btn-ghost" data-mm-action="backupData">↗️ ব্যাকআপ শেয়ার করুন</button></details>' : '')+
          (canRestore ? '<details class="card stack-sm"><summary class="sec">↩️ পুনরুদ্ধার (শুধু Admin)</summary><p class="small dim">Restore করলে বর্তমান হিসাব বদলে যাবে।</p><label class="filebtn" role="button" tabindex="0">⬆️ ব্যাকআপ ফাইল থেকে Restore<input type="file" accept="application/json,.json" class="hidden-file" data-mm-action="restoreData"></label><button class="btn-ghost" data-mm-action="restoreSafetySnapshot">সর্বশেষ Restore-এর আগের তথ্য ফেরত</button></details>' : '')+
          (cloudHasPermission("reports_view") ? '<section class="card stack-sm"><h2 class="sec">📚 ইতিহাস ও রিপোর্ট</h2><button class="btn-ghost" data-mm-action="goTab" data-mm-tab="history">🕘 সম্পাদনা ও মুছে ফেলার ইতিহাস</button>' +
          (cloudHasPermission("backup_export") ? '<button class="btn-ghost" data-mm-action="exportCSV">📊 Excel/CSV রিপোর্ট তৈরি</button>' : '') +
          '<button class="btn-ghost" data-mm-action="printReport">🖨️ প্রিন্ট / PDF</button></section>' : '')+
          cloudPanelHtml()+
        '</div>';
      }
      function applyTheme(){var mode=(S.settings&&S.settings.theme)||"system";document.documentElement.setAttribute("data-theme",mode);}
      function updateSetting(key,value){if(!cloudRequirePermission("settings_manage"))return;S.settings[key]=value;saveState();applyTheme();if(key==="theme")render();else showToast("সেটিংস সংরক্ষণ হয়েছে ✓");}
      function saveMessName(){if(!cloudRequirePermission("settings_manage"))return;var value=$("pref-mess-name").value.trim();if(!value){showToast("মেসের নাম লিখুন");return;}S.settings.messName=value;saveState();render();showToast("মেসের নাম সংরক্ষণ হয়েছে ✓");}
            function saveBackupToDevice() {
         if(!cloudRequirePermission("backup_export"))return;
         saveState();
        var payload={app:"Mess Manager",version:2,exportedAt:new Date().toISOString(),state:{
          month:S.month,members:S.members,deposits:S.deposits,expenses:S.expenses,meals:S.meals,
          preparerName:S.preparerName,nextId:S.nextId,history:S.history||[],settings:S.settings}};
        var blob=new Blob([JSON.stringify(payload,null,2)],{type:"application/json;charset=utf-8"});
        var filename="mess-backup-"+todayStr()+".json";
        function success(result){if(result&&result.cancelled){showToast("ব্যাকআপ সংরক্ষণ বাতিল হয়েছে");return;}S.settings.lastBackupAt=new Date().toISOString();saveState();showToast("ব্যাকআপ ফাইল সংরক্ষিত হয়েছে ✓");}
        if(window.MessNativeShare&&window.Capacitor&&window.Capacitor.isNativePlatform()&&window.MessNativeShare.saveBackupToDevice){
          window.MessNativeShare.saveBackupToDevice(blob,filename).then(success).catch(function(e){console.error("Backup save failed",e);showToast("ফাইল সংরক্ষণ করা যায়নি: "+(e&&e.message?e.message:"অনুমতি বা স্টোরেজ সমস্যা"))});
        }else{downloadBlob(blob,filename);S.settings.lastBackupAt=new Date().toISOString();saveState();showToast("ব্রাউজারের ডাউনলোডে ব্যাকআপ তৈরি হয়েছে");}
      }

function loadAuditLog(append) {
        if(!S.cloudSession || !S.cloudProfile || S.cloudProfile.role!=="admin" || S.cloudProfile.status!=="active" || !window.MessCloud || !window.MessCloud.getAuditLog)return;
        if(S.auditLogLoading)return;
        S.auditLogLoading=true;S.auditLogError="";render();
        window.MessCloud.getAuditLog(50,append?S.auditLogCursor:null).then(function(rows){
          rows=Array.isArray(rows)?rows:[];
          S.auditLog=append?(S.auditLog||[]).concat(rows):rows;
          S.auditLogCursor=rows.length?rows[rows.length-1].id:null;
          S.auditLogHasMore=rows.length===50;S.auditLogLoading=false;render();
        }).catch(function(error){
          S.auditLogLoading=false;S.auditLogError=error&&error.message?error.message:"Audit Log লোড করা যায়নি";render();
        });
      }
      function historyHtml() {
        var rows = (S.history || []).filter(function(x) { return x.action !== "__SYNC_TOMBSTONE__"; });
        var isCloudAdmin=!!(S.cloudSession && S.cloudProfile && S.cloudProfile.role==="admin" && S.cloudProfile.status==="active");
        var canClear = !S.cloudSession;
        var auditHtml="";
        if(isCloudAdmin){
          var auditRows=S.auditLog||[];
          var auditLabels={member:"সদস্য",deposit:"জমা",expense:"খরচ",meal:"মিল",profile:"অ্যাকাউন্ট",permission:"Permission"};
          var actionLabels={ADD:"যোগ",EDIT:"সম্পাদনা",DELETE:"মুছে ফেলা",ROLE_CHANGE:"Role পরিবর্তন",PERMISSION_CHANGE:"Permission পরিবর্তন",ACCOUNT_DISABLE:"Account নিষ্ক্রিয়",ACCOUNT_ENABLE:"Account সক্রিয়",ACCOUNT_CREATE:"Account তৈরি",ACCOUNT_DELETE:"Account মুছে ফেলা",LAST_ADMIN_PROTECTION_BLOCK:"শেষ Admin সুরক্ষা — চেষ্টা বাতিল"};
          auditHtml='<section class="card stack-sm"><div class="row"><h2 class="sec grow">🔒 নিরাপদ Audit Log</h2><span class="small dim">শুধু Admin</span></div>'+
            '<p class="small dim">Database trigger থেকে স্বয়ংক্রিয়ভাবে তৈরি। অ্যাপের সাধারণ ব্যবহার দিয়ে এই রেকর্ড সম্পাদনা বা মুছে ফেলা যায় না। সর্বশেষ পরিবর্তন আগে দেখানো হচ্ছে।</p>'+
            (S.auditLogError?'<p class="err">'+esc(S.auditLogError)+'</p><button class="btn-ghost" data-mm-action="loadAuditLog" data-mm-flag="false">আবার চেষ্টা করুন</button>':'')+
            (auditRows.length?'<ul class="plain stack-sm">'+auditRows.map(function(x){
              var d=new Date(x.created_at),stamp=isNaN(d.getTime())?"সময় অজানা":d.toLocaleString("bn-BD");
              var details="আগের তথ্য: "+JSON.stringify(x.before_data)+"\nপরের তথ্য: "+JSON.stringify(x.after_data);
              return '<li class="card stack-sm"><div class="row"><strong class="grow">'+esc(auditLabels[x.record_type]||x.record_type)+' · '+esc(x.record_id)+'</strong><span class="small dim">'+esc(stamp)+'</span></div><strong class="small">'+esc(actionLabels[x.action]||x.action)+' · '+esc(x.actor_name||"System")+'</strong><span class="small dim">Actor ID: '+esc(x.actor_user_id||"system")+' · '+esc(x.actor_role||"system")+(x.revision==null?"":" · Revision "+esc(x.revision))+'</span><details class="box"><summary>আগের ও পরের অবস্থা দেখুন</summary><pre>'+esc(details)+'</pre></details></li>';
            }).join("")+'</ul>':(S.auditLogLoading?'<p class="small dim">Audit Log লোড হচ্ছে…</p>':emptyHtml("এখনো কোনো Database Audit Log নেই।")))+
            (S.auditLogHasMore?'<button class="btn-ghost" data-mm-action="loadAuditLog" data-mm-flag="true" '+(S.auditLogLoading?'disabled':'')+'>আরও দেখুন</button>':'')+
            '</section>';
        }
        var html = '<div class="stack">'+auditHtml+'<section class="card stack-sm"><div class="row"><h2 class="sec grow">🕘 পুরোনো কার্যক্রমের ইতিহাস</h2>' +
          (canClear && rows.length ? '<button type="button" class="btn-ghost mm-style-7t892x" data-mm-action="clearHistory">ইতিহাস মুছুন</button>' : '') +
          '</div><p class="small dim">'+(S.cloudSession?'এটি আগের JSON Snapshot-এ থাকা Legacy History। নতুন পরিবর্তনের নির্ভরযোগ্য রেকর্ড উপরের Audit Log-এ সংরক্ষিত হয়।':'স্থানীয় ইতিহাসের সর্বশেষ ৫০০টি কার্যক্রম।')+'</p>' +
          (rows.length ? '<ul class="plain stack-sm">' + rows.map(function(x) {
            var d = new Date(x.at), stamp = isNaN(d.getTime()) ? "সময় অজানা" : d.toLocaleString("bn-BD");
            var details = "আগের তথ্য: " + JSON.stringify(x.before) + "\nপরের তথ্য: " + JSON.stringify(x.after);
            var restoreButton = x.action === "মুছুন" && S.cloudSession && S.cloudProfile && S.cloudProfile.role === "admin" && S.cloudProfile.status === "active"
              ? '<button type="button" class="btn" data-mm-action="restoreHistoryRecord" data-mm-id="' + Number(x.id) + '">↩️ এই তথ্য Restore করুন</button>' : '';
            return '<li class="card stack-sm"><div class="row"><strong class="grow">' + esc(x.label || x.type) +
              '</strong><span class="small dim">' + esc(stamp) + '</span></div><strong class="small">' +
              esc(x.type + " · " + x.action) + '</strong><details class="box"><summary>বিস্তারিত দেখুন</summary><pre>' +
              esc(details) + '</pre></details>' + restoreButton + '</li>';
          }).join("") + '</ul>' : emptyHtml("এখনো কোনো Legacy History নেই。")) +
          '</section></div>';
        return html;
      }
      function restoreHistoryRecord(historyId) {
        if(!S.cloudSession || !S.cloudProfile || S.cloudProfile.role!=="admin" || S.cloudProfile.status!=="active") { showToast("শুধু সক্রিয় Admin তথ্য Restore করতে পারবেন"); return; }
        var entry=(S.history||[]).find(function(x){return Number(x.id)===Number(historyId);});
        if(!entry || entry.action!=="মুছুন" || !entry.before) { showToast("Restore করার মতো মুছে ফেলা তথ্য পাওয়া যায়নি"); return; }
        var restored=[];
        function addIfMissing(list,item){ if(item && !list.some(function(x){return String(x.id)===String(item.id);})) { list.push(cloneData(item)); restored.push(item); } }
        if(entry.type==="সদস্য") {
          var snapshot=entry.before, member=snapshot.member||snapshot;
          addIfMissing(S.members,member);
          (snapshot.deposits||[]).forEach(function(x){addIfMissing(S.deposits,x);});
          (snapshot.meals||[]).forEach(function(x){addIfMissing(S.meals,x);});
          (snapshot.linkedExpenses||[]).forEach(function(x){var copy=cloneData(x);var current=S.expenses.find(function(e){return String(e.id)===String(copy.id);});if(current){if(current.paidBy==null)current.paidBy=member.id;}else addIfMissing(S.expenses,copy);});
        } else if(entry.type==="জমা") addIfMissing(S.deposits,entry.before);
        else if(entry.type==="খরচ") addIfMissing(S.expenses,entry.before);
        else if(entry.type==="মিল") addIfMissing(S.meals,entry.before);
        else { showToast("এই ধরনের তথ্য Restore সমর্থিত নয়"); return; }
        if(!restored.length && entry.type!=="সদস্য"){showToast("তথ্যটি আগে থেকেই আছে");return;}
        logHistory("পুনরুদ্ধার",entry.type,null,restored,entry.label||entry.type);
        S.nextId=Math.max(Number(S.nextId)||1,...restored.map(function(x){return (Number(x.id)||0)+1;}));
        saveState(); render(); showToast("নির্বাচিত তথ্য Restore হয়েছে ✓");
      }
      function clearHistory() {
        if (S.cloudSession) { showToast("Cloud History মুছে ফেলা বন্ধ; নিরাপদ Audit Log স্থায়ীভাবে সংরক্ষিত থাকে"); return; }
        if (!cloudRequirePermission("settings_manage")) return;
        if (!(S.history || []).length) { showToast("মুছার মতো কোনো ইতিহাস নেই"); return; }
        if (!confirm("সব কার্যক্রমের ইতিহাস মুছে ফেলবেন? সদস্য, মিল, জমা ও খরচের মূল তথ্য অক্ষত থাকবে। এই কাজটি ফিরিয়ে আনা যাবে না।")) return;
        S.history = (S.history || []).filter(function(x) { return x.action === "__SYNC_TOMBSTONE__"; }); saveState(); render(); showToast("কার্যক্রমের ইতিহাস মুছে ফেলা হয়েছে");
      }

      /* ---------- ছবি ---------- */
      function processPhoto(file, done) {
        var url = URL.createObjectURL(file);
        var img = new Image();
        img.onload = function () {
          try {
            var side = Math.min(img.naturalWidth, img.naturalHeight);
            var size = Math.min(512, side);
            var canvas = document.createElement("canvas");
            canvas.width = size; canvas.height = size;
            canvas.getContext("2d").drawImage(img,
              (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, size, size);
            done(canvas.toDataURL("image/jpeg", 0.85));
          } catch (e) { showToast("হয়নি: ছবি তৈরি করা যায়নি"); }
          URL.revokeObjectURL(url);
        };
        img.onerror = function () {
          URL.revokeObjectURL(url);
          showToast("হয়নি: ছবিটা পড়া যায়নি, JPG বা PNG ছবি দিন");
        };
        img.src = url;
      }
      function pickNewPhoto(input) {
        var f = input.files && input.files[0];
        input.value = "";
        if (!f) return;
        processPhoto(f, function (dataUrl) { ui.newMemberPhoto = dataUrl; render(); });
      }
      function clearNewPhoto() { ui.newMemberPhoto = null; render(); }
      function pickEditPhoto(input) {
        var f = input.files && input.files[0];
        input.value = "";
        if (!f) return;
        processPhoto(f, function (dataUrl) {
          var m = memberById(ui.editingMemberId);
          if (m) m.photo = dataUrl;
          showToast("সদস্যের ছবি যোগ হয়েছে ✓");
          render();
        });
      }
      function removeEditPhoto() {
        var m = memberById(ui.editingMemberId);
        if (m) m.photo = null;
        showToast("সদস্যের ছবি মুছে ফেলা হয়েছে");
        render();
      }
      function pickProfilePhoto(input) {
        var f = input.files && input.files[0];
        input.value = "";
        if (!f) return;
        processPhoto(f, function (dataUrl) {
          var m = memberById(S.profileId);
          if (m) m.photo = dataUrl;
          preparedStatement = null;
          showToast("সদস্যের ছবি যোগ হয়েছে ✓");
          render();
        });
      }
      function removeProfilePhoto() {
        var m = memberById(S.profileId);
        if (m) m.photo = null;
        preparedStatement = null;
        showToast("সদস্যের ছবি মুছে ফেলা হয়েছে");
        render();
      }

      /* ---------- প্রোফাইল ও বিবরণী ---------- */
      function statementText(p) {
        var m = p.member;
        var status = m.balance < 0 ? "দিতে হবে: " + taka(-m.balance)
          : m.balance > 0 ? "ফেরত পাবেন: " + taka(m.balance) : "হিসাব মিলেছে";
        var lines = [
          "*🍛 মেসের হিসাব বিবরণী*",
          "আসসালামু আলাইকুম " + m.name + ", " + monthLabel(p.month) + " মাসের হিসাব:",
          "মোট মিল: " + num(m.meals),
          "মিল রেট: " + taka(p.mealRate),
          "মিল খরচ: " + taka(m.mealCost),
          "ভাড়া-বিলের সমান ভাগ: " + taka(m.fixedShare),
          "মোট খরচ: " + taka(m.mealCost + m.fixedShare),
          "মোট জমা: " + taka(m.deposit) + " (নগদ " + taka(m.depositCash) + " + নিজের খরচ থেকে " + taka(m.expensePaid) + ")",
          "*" + status + "*"
        ];
        if (S.preparerName) lines.push("হিসাব প্রস্তুতকারী: " + S.preparerName);
        lines.push("", CREDIT + " (" + CREDIT_URL + ")");
        return lines.join("\n");
      }

      function profileHtml() {
        var p = profileData(S.profileId, S.month);
        if (!p.member) {
          return '<section class="card welcome"><p>এই সদস্যকে পাওয়া যায়নি।</p>' +
            '<button class="btn" data-mm-action="closeProfile">ফিরে যান</button></section>';
        }
        var m = p.member;
        var summary = [
          ["মোট মিল", num(m.meals) + "টি"], ["মিল রেট", taka(p.mealRate)],
          ["মিল খরচ", taka(m.mealCost)], ["ভাড়া-বিলের ভাগ", taka(m.fixedShare)],
          ["মোট খরচ", taka(m.mealCost + m.fixedShare)], ["মোট জমা", taka(m.deposit)]
        ];
        var html = '<div class="stack"><div><button class="backbtn" data-mm-action="closeProfile">‹ ফিরে যান</button></div>' +
          '<section class="hero mm-style-ei52k6"><div class="row">' + avatarHtml(m, "lg") +
          '<div class="grow"><h2 class="truncate mm-style-10dqj5n">' + esc(m.name) +
          (m.active ? "" : " (নিষ্ক্রিয়)") + "</h2>" +
          '<p class="mm-style-1i8r09i">' +
          (m.phone ? '<a href="tel:' + esc(m.phone) + '" class="mm-style-tb5nw3">' + esc(m.phone) + "</a>" : "হোয়াটসঅ্যাপ নম্বর দেওয়া নেই") +
          " · " + monthLabel(S.month) + "</p></div></div>" +
          '<div class="mm-style-d46xqr">' +
          '<p class="small mm-style-1oiclhb">' +
          (m.balance < 0 ? "দিতে হবে" : m.balance > 0 ? "ফেরত পাবেন" : "হিসাব মিলেছে") + "</p>" +
          '<p class="big mm-style-1097461">' + taka(Math.abs(m.balance)) + "</p></div>" +
          '<div class="grid3 mm-style-12mlj7z">' + summary.map(function (x) {
            return '<div class="cell"><div class="l">' + x[0] + '</div><div class="v">' + x[1] + "</div></div>";
          }).join("") + "</div>";
        if (S.preparerName) {
          html += '<p class="center mm-style-uwr2lk">হিসাব প্রস্তুতকারী: <strong>' +
            esc(S.preparerName) + "</strong></p>";
        }
        html += '<div class="row mm-style-ph3q3u">' +
          '<label class="pillbtn" role="button" tabindex="0">' + (m.photo ? "📷 ছবি বদলান" : "📷 ছবি যোগ করুন") +
          '<input aria-label="' + esc(m.name) + '-এর ছবি বেছে নিন" type="file" accept="image/*" class="hidden-file" data-mm-action="pickProfilePhoto" /></label>' +
          (m.photo ? '<button class="pillbtn" data-mm-action="removeProfilePhoto">ছবি মুছুন</button>' : "") +
          "</div></section>";

        html += '<section class="card stack mm-style-1web8hx"><h3 class="sec">📤 বিবরণী পাঠান</h3>' +
          '<div><label class="f" for="preparer-name">হিসাব প্রস্তুতকারীর নাম</label>' +
          '<div class="row"><input id="preparer-name" class="input grow" value="' + esc(S.preparerName) +
          '" placeholder="যেমন: শাহিদ" list="member-names" data-mm-action="setPreparer" />' +
          '<datalist id="member-names">' + S.members.map(function (x) {
            return '<option value="' + esc(x.name) + '"></option>';
          }).join("") + "</datalist>" +
          '<button type="button" class="btn" data-mm-action="savePreparer">সংরক্ষণ</button></div>' +
          '<p class="small dim mm-style-19c1miy">এই নাম বিবরণীর ছবি ও হোয়াটসঅ্যাপ বার্তায় উল্লেখ থাকবে।</p></div>' +
          '<button class="btn mm-style-akjizx" data-mm-action="sendWhatsAppStatement">হোয়াটসঅ্যাপে হিসাব বিবরণী পাঠান</button>' +
          '<details class="box"><summary>📝 লিখিত বিবরণী দেখুন</summary><pre>' +
          esc(statementText(p).replace(/\*/g, "")) + "</pre>" +
          '<button type="button" class="btn-ghost" data-mm-action="copyWrittenStatement">লিখিত হিসাব কপি করুন</button></details>' +
          '<details class="box"><summary>🖼️ বিবরণীর ছবি দেখুন</summary>' +
          '<img id="statement-img" alt="' + esc(m.name) + "-এর " + monthLabel(S.month) + ' মাসের হিসাব বিবরণীর ছবি" />' +
          '<p class="small dim">নামানো ছবি খুঁজে না পেলে এই ছবিটার স্ক্রিনশট নিয়ে হোয়াটসঅ্যাপ কথোপকথনে অ্যাটাচ করে পাঠাতে পারবেন।</p></details>' +
          '<button class="btn-ghost mm-style-akjizx" data-mm-action="downloadStatementImage">⬇️ ছবি নামান</button>' +
          '<p class="small dim mm-style-1097461">বাটনে চাপ দিলে বিবরণীর ছবি শেয়ার হবে এবং লিখিত হিসাব কপি হবে — শেয়ার মেনু থেকে হোয়াটসঅ্যাপ বেছে সদস্যের চ্যাটে ছবি পাঠিয়ে, কপি করা লিখিত হিসাবটা পেস্ট করে দিন।</p></section>';

        html += '<section class="stack-sm"><h3 class="sec">📅 মাস অনুযায়ী বিবরণী</h3><ul class="plain stack-sm">' +
          p.months.map(function (x) {
            return '<li><button class="card monthrow' + (x.month === S.month ? " current" : "") +
              '" aria-label="' + monthLabel(x.month) + ' মাসের বিবরণী দেখুন"' +
              (x.month === S.month ? ' aria-current="true"' : "") +
              ' data-mm-action="setProfileMonth" data-mm-month="' + esc(x.month) + '">' +
              '<span class="row mm-style-1tc0076"><strong>' + monthLabel(x.month) +
              (x.month === S.month ? " (দেখছেন)" : "") + '</strong><strong class="' +
              (x.balance < 0 ? "neg" : "pos") + '">' + taka(x.balance) + "</strong></span>" +
              '<span class="small dim mm-style-14761o2">মিল ' + num(x.meals) +
              "টি · জমা " + taka(x.deposit) + " · নিজের খরচ " + taka(x.expensePaid) +
              " · মিল খরচ " + taka(x.mealCost) +
              (x.fixedShare > 0 ? " · ভাড়া-বিলের ভাগ " + taka(x.fixedShare) : "") + "</span></button></li>";
          }).join("") + "</ul></section>";

        var depositRows = p.deposits.map(function (d) {
          return { date: d.date, label: d.note || "নগদ জমা", amount: d.amount };
        }).concat(p.expensesPaid.map(function (e) {
          return { date: e.date, label: "নিজের খরচ থেকে জমা · " + e.title, amount: e.amount };
        })).sort(function (a, b) { return b.date.localeCompare(a.date); });
        html += '<section class="stack-sm"><h3 class="sec">💰 ' + monthLabel(S.month) + " — জমার বিবরণ</h3>" +
          (depositRows.length === 0 ? emptyHtml("এ মাসে কোনো জমা ওঠেনি।")
            : '<ul class="plain stack-sm">' + depositRows.map(function (d) {
              return '<li class="card row mm-style-10cj5h7"><div class="grow">' +
                '<p class="truncate mm-style-1v5hl5j">' + esc(d.label) + "</p>" +
                '<p class="small dim mm-style-1097461">' + dateLabel(d.date) + "</p></div>" +
                '<p class="bold pos mm-style-1097461">' + taka(d.amount) + "</p></li>";
            }).join("") + "</ul>") + "</section>";

        html += '<section class="stack-sm"><h3 class="sec">🛒 ' + monthLabel(S.month) + " — নিজে করা খরচ</h3>" +
          (p.expensesPaid.length === 0 ? emptyHtml("এ মাসে নিজের পকেট থেকে কোনো খরচ করেননি।")
            : '<ul class="plain stack-sm">' + p.expensesPaid.map(function (e) {
              return '<li class="card row mm-style-10cj5h7"><div class="grow">' +
                '<p class="truncate mm-style-1v5hl5j">' + esc(e.title) + "</p>" +
                '<p class="small dim mm-style-1097461">' + dateLabel(e.date) + " · " + esc(e.category) + "</p></div>" +
                '<p class="bold mm-style-1097461">' + taka(e.amount) + "</p></li>";
            }).join("") + "</ul>") + "</section>";

        if (p.dailyMeals.length > 0) {
          html += '<section class="stack-sm"><h3 class="sec">🍛 ' + monthLabel(S.month) + " — দিন অনুযায়ী মিল</h3>" +
            '<ul class="chips">' + p.dailyMeals.map(function (d) {
              return "<li>" + dateLabel(d.date) + ": " + num(d.count) + "</li>";
            }).join("") + "</ul></section>";
        }
                html += "</div>";
        return html;
      }
      function setProfileMonth(month) { if(!cloudRequirePermission("settings_manage"))return; S.month = month; ui.mealDate = null; render(); }
      function setPreparer(v) { S.preparerName = v.trim(); preparedStatement = null; render(); }
      function savePreparer() {
        if(!cloudRequirePermission("settings_manage"))return;
        S.preparerName = $("preparer-name").value.trim();
        preparedStatement = null;
        showToast("প্রস্তুতকারীর নাম বসানো হয়েছে ✓");
        render();
      }
      function copyText(text) {
        function fallback() {
          try {
            var ta = document.createElement("textarea");
            ta.value = text;
            ta.className = "mm-clipboard-helper";
            document.body.appendChild(ta);
            ta.select();
            document.execCommand("copy");
            ta.remove();
          } catch (e) { /* কপি না হলেও শেয়ার চলবে */ }
        }
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).catch(fallback);
          } else fallback();
        } catch (e) { fallback(); }
      }
      function copyWrittenStatement() {
        copyText(statementText(profileData(S.profileId, S.month)));
        showToast("লিখিত হিসাব কপি হয়েছে ✓");
      }

      function makeStatementImage(p) {
        return new Promise(function (resolve, reject) {
          var m = p.member;
          function draw(photo) {
            var W = 1080, H = 1980;
            var canvas = document.createElement("canvas");
            canvas.width = W; canvas.height = H;
            var ctx = canvas.getContext("2d");
            if (!ctx) { reject(new Error("ছবি বানানো যায়নি")); return; }
            function font(size, weight) {
              return (weight || 400) + " " + size + 'px "Noto Sans Bengali", system-ui, sans-serif';
            }
            function roundRect(x, y, w, h, r) {
              ctx.beginPath();
              ctx.moveTo(x + r, y);
              ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
              ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r);
              ctx.closePath();
            }
            ctx.fillStyle = "#f4f8f6"; ctx.fillRect(0, 0, W, H);
            ctx.fillStyle = "#ffffff"; roundRect(48, 48, W - 96, H - 96, 48); ctx.fill();
            ctx.strokeStyle = "#dce9e2"; ctx.lineWidth = 3; roundRect(48, 48, W - 96, H - 96, 48); ctx.stroke();
            ctx.fillStyle = "#075e50"; roundRect(48, 48, W - 96, 430, 48); ctx.fill();
            ctx.fillRect(48, 410, W - 96, 68);
            ctx.textAlign = "center"; ctx.fillStyle = "#ffffff";
            ctx.font = font(52, 700); ctx.fillText("🍛 মেস ম্যানেজার", W / 2, 140);
            var pcx = W / 2, pcy = 252, pr = 72;
            ctx.save();
            ctx.beginPath(); ctx.arc(pcx, pcy, pr, 0, Math.PI * 2); ctx.closePath(); ctx.clip();
            if (photo) {
              var side = Math.min(photo.naturalWidth, photo.naturalHeight);
              ctx.drawImage(photo, (photo.naturalWidth - side) / 2, (photo.naturalHeight - side) / 2,
                side, side, pcx - pr, pcy - pr, pr * 2, pr * 2);
            } else {
              ctx.fillStyle = "rgba(255,255,255,0.18)"; ctx.fillRect(pcx - pr, pcy - pr, pr * 2, pr * 2);
              ctx.fillStyle = "#ffffff"; ctx.font = font(76, 700);
              ctx.fillText(m.name.slice(0, 1), pcx, pcy + 27);
            }
            ctx.restore();
            ctx.strokeStyle = "rgba(255,255,255,0.55)"; ctx.lineWidth = 4;
            ctx.beginPath(); ctx.arc(pcx, pcy, pr, 0, Math.PI * 2); ctx.stroke();
            ctx.fillStyle = "#ffffff";
            ctx.font = font(64, 700); ctx.fillText(m.name, W / 2, 392);
            ctx.font = font(44, 500); ctx.globalAlpha = 0.85;
            ctx.fillText(monthLabel(p.month) + " মাসের বিবরণী", W / 2, 450);
            ctx.globalAlpha = 1;
            var rows = [
              ["মোট মিল", num(m.meals) + "টি"],
              ["মিল রেট (প্রতি মিল)", taka(p.mealRate)],
              ["মিল খরচ", taka(m.mealCost)],
              ["ভাড়া-বিলের সমান ভাগ", taka(m.fixedShare)],
              ["মোট খরচ", taka(m.mealCost + m.fixedShare)],
              ["নগদ জমা", taka(m.depositCash)],
              ["নিজের খরচ থেকে জমা", taka(m.expensePaid)],
              ["মোট জমা", taka(m.deposit)]
            ];
            var y = 600;
            rows.forEach(function (row) {
              ctx.textAlign = "left"; ctx.fillStyle = "#64748b"; ctx.font = font(46, 500);
              ctx.fillText(row[0], 120, y);
              ctx.textAlign = "right"; ctx.fillStyle = "#142b23"; ctx.font = font(46, 700);
              ctx.fillText(row[1], W - 120, y);
              ctx.strokeStyle = "#dce9e2"; ctx.lineWidth = 2;
              ctx.beginPath(); ctx.moveTo(120, y + 34); ctx.lineTo(W - 120, y + 34); ctx.stroke();
              y += 104;
            });
            var negative = m.balance < 0;
            ctx.fillStyle = negative ? "#fef2f2" : "#f0fdf4";
            roundRect(96, y + 6, W - 192, 190, 36); ctx.fill();
            ctx.textAlign = "center";
            ctx.fillStyle = "#64748b"; ctx.font = font(44, 600);
            ctx.fillText(negative ? "দিতে হবে" : m.balance > 0 ? "ফেরত পাবেন" : "হিসাব মিলেছে", W / 2, y + 78);
            ctx.fillStyle = negative ? "#d94b61" : "#0e956c"; ctx.font = font(84, 700);
            ctx.fillText(taka(Math.abs(m.balance)), W / 2, y + 168);
            if (S.preparerName) {
              ctx.fillStyle = "#075e50"; ctx.font = font(44, 700);
              ctx.fillText("হিসাব প্রস্তুতকারী: " + S.preparerName, W / 2, H - 265);
            }
            ctx.fillStyle = "#94a3b8"; ctx.font = font(36, 400);
            ctx.fillText("ব্যালেন্স = জমা − মিল খরচ − ভাড়া-বিলের সমান ভাগ", W / 2, H - 195);
            ctx.fillStyle = "#075e50"; ctx.font = font(42, 700);
            ctx.fillText(CREDIT, W / 2, H - 115);
            canvas.toBlob(function (b) {
              if (b) resolve(b); else reject(new Error("ছবি বানানো যায়নি"));
            }, "image/png");
          }
          function start() {
            if (!m.photo) { draw(null); return; }
            var img = new Image();
            img.onload = function () { draw(img); };
            img.onerror = function () { draw(null); };
            img.src = m.photo;
          }
          if (document.fonts && document.fonts.ready) document.fonts.ready.then(start, start);
          else start();
        });
      }
      function statementKey(p) {
        var m = p.member;
        return [S.profileId, S.month, m.balance, m.meals, m.deposit, m.fixedShare,
          m.photo ? m.photo.length : 0, S.preparerName].join("|");
      }
      function prepareStatement() {
        var p = profileData(S.profileId, S.month);
        if (!p.member) return;
        var key = statementKey(p);
        if (preparedStatement && preparedStatement.key === key) {
          var img0 = $("statement-img");
          if (img0) img0.src = preparedStatement.url;
          return;
        }
        makeStatementImage(p).then(function (blob) {
          var file = new File([blob], "mess-hisab-" + S.month + ".png", { type: "image/png" });
          preparedStatement = { key: key, file: file, url: URL.createObjectURL(blob) };
          var img = $("statement-img");
          if (img && S.profileId != null) img.src = preparedStatement.url;
        }).catch(function () { /* পাঠানোর সময় আবার চেষ্টা হবে */ });
      }
      function downloadBlob(blob, filename) {
        var url = URL.createObjectURL(blob);
        var a = document.createElement("a");
        a.href = url; a.download = filename;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
      }
      function downloadStatementImage() {
        var p = profileData(S.profileId, S.month);
        makeStatementImage(p).then(function (blob) {
          downloadBlob(blob, "mess-hisab-" + S.month + ".png");
          showToast("বিবরণীর ছবি নামানো হয়েছে ✓");
        }).catch(function () { showToast("ছবি বানানো যায়নি"); });
      }
      function sendWhatsAppStatement() {
        var p = profileData(S.profileId, S.month);
        var text = statementText(p);
        copyText(text);
        var filename = "mess-hisab-" + S.month + ".png";

        function fallbackShare(file) {
          if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
            navigator.share({ title: "মেসের হিসাব বিবরণী", text: text, files: [file] }).then(function () {
              showToast("শেয়ার মেনু খুলেছে — হোয়াটসঅ্যাপ নির্বাচন করে পাঠিয়ে দিন ✓");
            }).catch(function (e) {
              if (e && e.name === "AbortError") {
                showToast("শেয়ার বাতিল হয়েছে — হিসাবের লেখা কপি করা আছে");
              } else {
                downloadBlob(file, filename);
                showToast("এখানে সরাসরি শেয়ার সুবিধা নেই — ছবি নামানো হয়েছে, লেখা কপি করা আছে");
              }
            });
            return;
          }
          downloadBlob(file, filename);
          showToast("সরাসরি শেয়ার সুবিধা নেই — ছবি নামানো হয়েছে, লেখা কপি করা আছে");
        }

        function shareFile(file) {
          // Android Capacitor build: write the PNG into app cache, then invoke
          // the native Android Sharesheet with both the image URI and caption.
          if (window.MessNativeShare && window.Capacitor && window.Capacitor.isNativePlatform()) {
            window.MessNativeShare.shareStatement(file, filename, text).then(function () {
              showToast("Android শেয়ার মেনু খুলেছে — হোয়াটসঅ্যাপ নির্বাচন করে পাঠিয়ে দিন ✓");
            }).catch(function (e) {
              console.error("Native share failed:", e);
              fallbackShare(file);
            });
            return;
          }
          fallbackShare(file);
        }

        if (preparedStatement && preparedStatement.key === statementKey(p)) {
          shareFile(preparedStatement.file);
          return;
        }
        makeStatementImage(p).then(function (blob) {
          shareFile(new File([blob], filename, { type: "image/png" }));
        }).catch(function () {
          showToast("লিখিত হিসাব কপি হয়েছে — ছবি তৈরি করা যায়নি, নিচের বিবরণী থেকে স্ক্রিনশট নিন");
        });
      }


      function dispatchMmAction(element,event,eventType) {
        var data=element.dataset||{},id=data.mmId==null?null:Number(data.mmId);
        if(eventType==="submit")event.preventDefault();
        switch(eventType+":"+data.mmAction) {
          case "click:hideToast": hideToast(); break;
          case "click:goTab": goTab(data.mmTab); break;
          case "click:openProfile": openProfile(id); break;
          case "click:shiftMonthUI": shiftMonthUI(Number(data.mmStep)); break;
          case "click:stepMeal": stepMeal(id,Number(data.mmStep)); break;
          case "click:fillDayMeals": fillDayMeals(); break;
          case "click:bulkMonthMeals": bulkMonthMeals(); break;
          case "click:monthMealTotal": monthMealTotal(); break;
          case "click:cancelEditExpense": cancelEditExpense(); break;
          case "click:startEditExpense": startEditExpense(id); break;
          case "click:deleteExpense": deleteExpense(id); break;
          case "click:cancelEditDeposit": cancelEditDeposit(); break;
          case "click:startEditDeposit": startEditDeposit(id); break;
          case "click:deleteDeposit": deleteDeposit(id); break;
          case "click:clearNewPhoto": clearNewPhoto(); break;
          case "click:removeEditPhoto": removeEditPhoto(); break;
          case "click:cancelEditMember": cancelEditMember(); break;
          case "click:startEditMember": startEditMember(id); break;
          case "click:askDeleteMember": askDeleteMember(id); break;
          case "click:deleteMember": deleteMember(id); break;
          case "click:cloudConfigure": cloudConfigure(); break;
          case "click:cloudLogin": cloudLogin(); break;
          case "click:cloudSignup": cloudSignup(); break;
          case "click:cloudResetPassword": cloudResetPassword(); break;
          case "click:cloudLogout": cloudLogout(); break;
          case "click:cloudRefresh": cloudRefresh(); break;
          case "click:cloudImportLocal": cloudImportLocal(); break;
          case "click:cloudLoadUsers": cloudLoadUsers(); break;
          case "click:cloudOpenPermissions": cloudOpenPermissions(data.mmUserId); break;
          case "click:uploadMyProfilePhoto": uploadMyProfilePhoto(); break;
          case "click:cancelProfilePhotoPreview": cancelProfilePhotoPreview(); break;
          case "click:cloudSaveMyProfile": cloudSaveMyProfile(data.mmFirstTime==="true"); break;
          case "click:cloudSavePermissions": cloudSavePermissions(); break;
          case "click:cloudClosePermissions": cloudClosePermissions(); break;
          case "click:saveMessName": saveMessName(); break;
          case "click:saveBackupToDevice": saveBackupToDevice(); break;
          case "click:backupData": backupData(); break;
          case "click:restoreSafetySnapshot": restoreSafetySnapshot(); break;
          case "click:exportCSV": exportCSV(); break;
          case "click:printReport": printReport(); break;
          case "click:loadAuditLog": loadAuditLog(data.mmFlag==="true"); break;
          case "click:clearHistory": clearHistory(); break;
          case "click:restoreHistoryRecord": restoreHistoryRecord(id); break;
          case "click:closeProfile": closeProfile(); break;
          case "click:removeProfilePhoto": removeProfilePhoto(); break;
          case "click:savePreparer": savePreparer(); break;
          case "click:sendWhatsAppStatement": sendWhatsAppStatement(); break;
          case "click:copyWrittenStatement": copyWrittenStatement(); break;
          case "click:downloadStatementImage": downloadStatementImage(); break;
          case "click:setProfileMonth": setProfileMonth(data.mmMonth); break;
          case "change:setMealDate": setMealDate(element.value); break;
          case "change:manualMeal": manualMeal(id,element); break;
          case "change:pickNewPhoto": pickNewPhoto(element); break;
          case "change:pickEditPhoto": pickEditPhoto(element); break;
          case "change:cloudSetUser": cloudSetUser(data.mmUserId,data.mmField,element.value); break;
          case "change:previewMyProfilePhoto": previewMyProfilePhoto(element); break;
          case "change:updateSetting": updateSetting(data.mmSetting,element.value); break;
          case "change:restoreData": restoreData(element); break;
          case "change:pickProfilePhoto": pickProfilePhoto(element); break;
          case "change:setPreparer": setPreparer(element.value); break;
          case "submit:submitExpense": submitExpense(event); break;
          case "submit:submitDeposit": submitDeposit(event); break;
          case "submit:submitMember": submitMember(event); break;
          case "submit:submitEditMember": submitEditMember(event); break;
          default: return false;
        }
        return true;
      }
      function findMmActionElement(target,selector) {
        if(!target)return null;
        if(target.nodeType===3)target=target.parentElement;
        return target&&target.closest?target.closest(selector):null;
      }
      document.addEventListener("click",function(event){var el=findMmActionElement(event.target,"[data-mm-action]");if(el)dispatchMmAction(el,event,"click");});
      document.addEventListener("change",function(event){var el=findMmActionElement(event.target,"[data-mm-action]");if(el)dispatchMmAction(el,event,"change");});
      document.addEventListener("submit",function(event){var el=findMmActionElement(event.target,"form[data-mm-action]");if(el)dispatchMmAction(el,event,"submit");});
      document.addEventListener("keydown",function(event){
        if(event.key!=="Enter"&&event.key!==" ")return;
        var label=findMmActionElement(event.target,'label.filebtn[role="button"],label.pillbtn[role="button"],label.profile-avatar-picker[role="button"]');
        if(!label)return;
        var input=label.querySelector('input[type="file"]');
        if(!input)return;
        event.preventDefault();
        input.click();
      });

      window.addEventListener("online",function(){if(!cloudOfflineMode)scheduleCloudSync();refreshGlobalSyncIndicator();});
      window.addEventListener("offline",refreshGlobalSyncIndicator);
      window.addEventListener("online",function(){if(!cloudOfflineMode||cloudOnlineRestoreInFlight||!S.cloudSession)return;cloudOnlineRestoreInFlight=true;cloudAfterLogin().then(function(){render();retryPendingCloudSync();}).catch(function(error){console.warn("Online account refresh deferred",error)}).finally(function(){cloudOnlineRestoreInFlight=false;});});
      loadState();
      if(window.MessCloud&&window.MessCloud.init()){
        window.MessCloud.getSession().then(async function(session){
          if(session){try{await cloudAfterLogin();}catch(e){console.warn("Cloud login restore failed",e);if(!restoreCachedCloudSession(session)){S.cloudSession=session;S.cloudReady=false;showToast("অফলাইনে অ্যাকাউন্ট খোলা যাচ্ছে না—আগে একবার অনলাইনে প্রবেশ করুন।");}}}
          cloudSessionRestoring=false;
          render();
        }).catch(function(e){console.error("Session restoration failed",e);cloudSessionRestoring=false;render();showToast("অ্যাকাউন্ট যাচাই করা যায়নি। ইন্টারনেট সংযোগ পরীক্ষা করুন।");});
      }else{
        cloudSessionRestoring=false;
        render();
      }
      render();
      if (S.settings.lastBackupAt && (Date.now()-new Date(S.settings.lastBackupAt).getTime()) > S.settings.backupReminderDays*86400000) showToast("🔔 ব্যাকআপ নেওয়ার সময় হয়েছে — সেটিংসে গিয়ে ব্যাকআপ নিন");
