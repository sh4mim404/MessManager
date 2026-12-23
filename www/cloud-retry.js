      var pendingRetryInFlight=false;
      async function retryPendingCloudSync(){
        if(pendingRetryInFlight||!navigator.onLine||!S.cloudReady||!S.cloudProfile||S.cloudProfile.status!=="active"||!window.MessCloud)return;
        pendingRetryInFlight=true;
        try{
          var result=await window.MessCloud.flushPendingState(cloudPayload());
          if(result.synced){
            var remote=await window.MessCloud.pullState();
            if(remote.data&&Array.isArray(remote.data.members)){applyCloudPayload(remote.data,remote.revision);S.cloudReady=true;lastCloudSnapshot=JSON.stringify(cloudPayload());}
            if(S.cloudSession&&S.cloudSession.user&&result.result)writeCloudBaseline(S.cloudSession.user.id,result.result.revision,lastCloudSnapshot);
            recordCloudSuccess();var el=document.getElementById("cloud-sync-status");if(el)el.textContent="☁️ সব পরিবর্তন স্বয়ংক্রিয়ভাবে Sync হয়েছে";
            render();showToast("ইন্টারনেট ফিরেছে—অফলাইন পরিবর্তন স্বয়ংক্রিয়ভাবে Sync হয়েছে ✓");
          }
        }catch(e){
          console.warn("Automatic offline merge retry deferred",e);
          var el=document.getElementById("cloud-sync-status");if(el)el.textContent="⏳ পরিবর্তন নিরাপদে রাখা হয়েছে—স্বয়ংক্রিয় Sync আবার চেষ্টা হবে";
        }finally{pendingRetryInFlight=false;}
      }
      window.addEventListener("online",retryPendingCloudSync);
      window.addEventListener("focus",retryPendingCloudSync);
      window.setInterval(retryPendingCloudSync,30000);
      document.addEventListener("visibilitychange",function(){if(document.visibilityState==="visible")retryPendingCloudSync();});
