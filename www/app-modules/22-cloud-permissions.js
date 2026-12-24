      "use strict";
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
