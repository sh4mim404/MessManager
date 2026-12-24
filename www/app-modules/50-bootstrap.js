      "use strict";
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
