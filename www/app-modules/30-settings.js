      "use strict";
      function settingsHtml() {
        var st=S.settings;
        var canRestore=!S.cloudSession||(S.cloudProfile&&S.cloudProfile.role==="admin"&&S.cloudProfile.status==="active");
        return '<div class="stack">'+
          (cloudHasPermission("settings_manage") ? '<section class="card stack-sm"><h2 class="sec">⚙️ সাধারণ সেটিংস</h2><label class="f" for="pref-mess-name">মেসের নাম</label><input id="pref-mess-name" class="input" maxlength="50" value="'+esc(st.messName)+'" placeholder="মেসের নাম"><button class="btn" data-mm-action="saveMessName">নাম সংরক্ষণ করুন</button><label class="f" for="pref-theme">অ্যাপের থিম</label><select id="pref-theme" class="input" data-mm-action="updateSetting" data-mm-setting="theme"><option value="system"'+(st.theme==="system"?" selected":"")+'>ফোনের থিম অনুযায়ী</option><option value="light"'+(st.theme==="light"?" selected":"")+'>লাইট থিম</option><option value="dark"'+(st.theme==="dark"?" selected":"")+'>ডার্ক থিম</option></select></section>' : '')+
          (cloudHasPermission("backup_export") ? '<details class="card stack-sm"><summary class="sec">💾 ব্যাকআপ</summary><p class="small dim">নিজের ডিভাইসে নিয়মিত ব্যাকআপ রাখুন।</p><button class="btn" data-mm-action="saveBackupToDevice">📥 ফোনে ব্যাকআপ সংরক্ষণ</button><button class="btn-ghost" data-mm-action="backupData">↗️ ব্যাকআপ শেয়ার করুন</button></details>' : '')+
          (canRestore ? '<details class="card stack-sm"><summary class="sec">↩️ পুনরুদ্ধার (শুধু Admin)</summary><p class="small dim">Restore করলে বর্তমান হিসাব বদলে যাবে।</p><label class="filebtn">⬆️ ব্যাকআপ ফাইল থেকে Restore<input type="file" accept="application/json,.json" class="hidden-file" data-mm-action="restoreData"></label><button class="btn-ghost" data-mm-action="restoreSafetySnapshot">সর্বশেষ Restore-এর আগের তথ্য ফেরত</button></details>' : '')+
          (cloudHasPermission("reports_view") ? '<section class="card stack-sm"><h2 class="sec">📚 ইতিহাস ও রিপোর্ট</h2><button class="btn-ghost" data-mm-action="goTab" data-mm-tab="history">🕘 সম্পাদনা ও মুছে ফেলার ইতিহাস</button>' +
          (cloudHasPermission("backup_export") ? '<button class="btn-ghost" data-mm-action="exportCSV">📊 Excel/CSV রিপোর্ট তৈরি</button>' : '') +
          '<button class="btn-ghost" data-mm-action="printReport">🖨️ প্রিন্ট / PDF</button></section>' : '')+
          cloudPanelHtml()+
        '</div>';
      }
      function applyTheme(){var mode=(S.settings&&S.settings.theme)||"system";document.documentElement.setAttribute("data-theme",mode);document.documentElement.style.colorScheme=mode==="system"?"light dark":mode;}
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

