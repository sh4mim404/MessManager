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
