      "use strict";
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
