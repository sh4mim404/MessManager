      "use strict";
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

