const CONFIG_KEY = "mess-manager-cloud-config-v1";
let client = null, authListener = null, revision = 0, channel = null, permissionRpcAvailable = null;
const DEFAULT_CONFIG={url:"https://matldhmoytjsoyydgiqn.supabase.co",anonKey:"sb_publishable_W7ZYhDYVs6IJgY61jPfDqw_Vgq4y2W8"};
function getConfig(){try{return JSON.parse(localStorage.getItem(CONFIG_KEY)||"null")||DEFAULT_CONFIG}catch(_){return DEFAULT_CONFIG}}
function configure(url,anonKey){
 const cleanUrl=String(url||"").trim().replace(/\/$/,""),cleanKey=String(anonKey||"").trim();
 if(!/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(cleanUrl))throw new Error("Supabase Project URL সঠিক নয়");
 if(cleanKey.length<30)throw new Error("Supabase Publishable/Anon Key সঠিক নয়");
 localStorage.setItem(CONFIG_KEY,JSON.stringify({url:cleanUrl,anonKey:cleanKey}));
 if(!window.supabase||typeof window.supabase.createClient!=="function")throw new Error("Supabase লাইব্রেরি লোড হয়নি। ইন্টারনেট সংযোগ পরীক্ষা করে অ্যাপ আবার খুলুন।");
 client=window.supabase.createClient(cleanUrl,cleanKey,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:false},realtime:{params:{eventsPerSecond:5}}});return true;
}
function init(){const c=getConfig();if(!c)return false;configure(c.url,c.anonKey);return true}
function requireClient(){if(!client&&!init())throw new Error("আগে Supabase সংযোগ সেটআপ করুন");return client}
async function signUp(email,password){const {data,error}=await requireClient().auth.signUp({email:email.trim(),password});if(error)throw error;return data}
function clearPersistedAuth(){
 const cfg=getConfig(),ref=new URL(cfg.url).hostname.split(".")[0],key="sb-"+ref+"-auth-token";
 try{localStorage.removeItem(key);sessionStorage.removeItem(key)}catch(_){}
}
async function signIn(email,password){
 const cfg=getConfig();
 const oldClient=requireClient();
 // Fully dispose the previous local session and client before authenticating another account.
 if(authListener){try{authListener.unsubscribe()}catch(_){}authListener=null}
 try{await oldClient.auth.signOut({scope:"local"})}catch(e){console.warn("Previous local session cleanup",e)}
 clearPersistedAuth();
 client=null;
 configure(cfg.url,cfg.anonKey);
 const freshClient=requireClient();
 const {data,error}=await freshClient.auth.signInWithPassword({email:String(email||"").trim(),password:String(password||"")});
 if(error){try{await freshClient.auth.signOut({scope:"local"})}catch(_){}clearPersistedAuth();throw error}
 if(!data||!data.session||!data.user||data.session.user.id!==data.user.id){
  try{await freshClient.auth.signOut({scope:"local"})}catch(_){}clearPersistedAuth();
  throw new Error("নতুন অ্যাকাউন্টের সেশন তৈরি হয়নি। আবার চেষ্টা করুন।");
 }
 return data;
}
async function signOut(){
 const c=requireClient();let error=null;
 try{const result=await c.auth.signOut({scope:"local"});error=result.error||null}
 finally{
  clearPersistedAuth();revision=0;
  if(channel){try{await c.removeChannel(channel)}catch(_){}channel=null}
 }
 if(error)throw error;
}
async function resetPassword(email){const {error}=await requireClient().auth.resetPasswordForEmail(email.trim());if(error)throw error}
function getStoredSession(){const cfg=getConfig();if(!cfg)return null;try{const ref=new URL(cfg.url).hostname.split(".")[0],stored=JSON.parse(localStorage.getItem("sb-"+ref+"-auth-token")||"null"),session=stored&&stored.currentSession||stored;return session&&session.user&&session.access_token?session:null}catch(_){return null}}
async function getSession(){try{const {data,error}=await requireClient().auth.getSession();if(!error&&data&&data.session)return data.session;const stored=getStoredSession();if(stored)return stored;if(error)throw error;return null}catch(error){const stored=getStoredSession();if(stored)return stored;throw error}}
function onAuthStateChange(cb){if(authListener)authListener.unsubscribe();authListener=requireClient().auth.onAuthStateChange((event,session)=>cb(event,session)).data.subscription;return authListener}
async function getMyProfile(){const c=requireClient(),{data:{user}}=await c.auth.getUser();if(!user)return null;const {data,error}=await c.from("mess_profiles").select("user_id,email,name,phone,profile_image,role,status,created_at").eq("user_id",user.id).single();if(error)throw error;return data}
async function pullState(){const c=requireClient(),result=await c.rpc("mess_get_permitted_state");if(!result.error){permissionRpcAvailable=true;const data=result.data;if(!data||!data.data)throw new Error("অনুমতি অনুযায়ী হিসাব আনা যায়নি");revision=Number(data.revision)||0;return data}if(result.error.code==="PGRST202"){permissionRpcAvailable=false;const fallback=await c.from("mess_state").select("data,revision,updated_at").eq("id",1).single();if(fallback.error){if(fallback.error.code==="42501")permissionRpcAvailable=null;throw fallback.error}revision=Number(fallback.data.revision)||0;return fallback.data}throw result.error}
let pushQueue=Promise.resolve();
async function pushState(state){
 // Capture the client and immutable snapshot when the caller requests a write.
 // A queued write must never cross an account switch.
 const requestClient=requireClient(),snapshot=JSON.parse(JSON.stringify(state));
 const run=async function(){
  if(requestClient!==client)throw new Error("অ্যাকাউন্ট পরিবর্তনের সময় অপেক্ষমাণ Sync বাতিল হয়েছে");
  const c=requestClient,expected=revision;
  if(permissionRpcAvailable===false){
   const fallback=await c.from("mess_state").update({data:snapshot,revision:expected+1,updated_at:new Date().toISOString()}).eq("id",1).eq("revision",expected).select("revision,updated_at").maybeSingle();
   if(fallback.error){if(fallback.error.code==="42501")permissionRpcAvailable=null;throw fallback.error}
   if(!fallback.data){const latest=await pullState();const conflict=new Error("অন্য Admin ইতোমধ্যে হিসাব পরিবর্তন করেছেন। সর্বশেষ তথ্য রিলোড করা হয়েছে।");conflict.code="SYNC_CONFLICT";conflict.latest=latest;throw conflict}
   revision=Number(fallback.data.revision)||0;return fallback.data;
  }
  let result=await c.rpc("mess_push_permitted_state",{p_data:snapshot,p_expected_revision:expected});
  if(result.error&&result.error.code==="PGRST202"){
   permissionRpcAvailable=false;
   const fallback=await c.from("mess_state").update({data:snapshot,revision:expected+1,updated_at:new Date().toISOString()}).eq("id",1).eq("revision",expected).select("revision,updated_at").maybeSingle();
   if(fallback.error){if(fallback.error.code==="42501")permissionRpcAvailable=null;throw fallback.error}
   if(!fallback.data){const latest=await pullState();const conflict=new Error("অন্য Admin ইতোমধ্যে হিসাব পরিবর্তন করেছেন। সর্বশেষ তথ্য রিলোড করা হয়েছে।");conflict.code="SYNC_CONFLICT";conflict.latest=latest;throw conflict}
   revision=Number(fallback.data.revision)||0;return fallback.data;
  }
  if(result.error){if(result.error.code==="40001"){result.error.code="SYNC_CONFLICT";result.error.message="অন্য সদস্য ইতোমধ্যে হিসাব পরিবর্তন করেছেন। সর্বশেষ তথ্য Sync করুন";}throw result.error}
  if(!result.data||typeof result.data.revision==="undefined")throw new Error("সিঙ্কের ফলাফল পাওয়া যায়নি");
  permissionRpcAvailable=true;revision=Number(result.data.revision)||0;return result.data;
 };
 const pending=pushQueue.then(run,run);
 pushQueue=pending.then(()=>undefined,()=>undefined);
 return pending;
}
const PENDING_SYNC_PREFIX = "mess-manager-pending-sync-v1:";
function pendingKey(userId){return PENDING_SYNC_PREFIX+String(userId||"")}
const PENDING_DB_NAME="mess-manager-offline-v1",PENDING_DB_VERSION=1,PENDING_STORE="pending";
let pendingDbPromise=null;
function openPendingDb(){
 if(!("indexedDB" in window))return Promise.reject(new Error("IndexedDB unavailable"));
 if(pendingDbPromise)return pendingDbPromise;
 pendingDbPromise=new Promise((resolve,reject)=>{
  const request=indexedDB.open(PENDING_DB_NAME,PENDING_DB_VERSION);
  request.onupgradeneeded=()=>{const db=request.result;if(!db.objectStoreNames.contains(PENDING_STORE))db.createObjectStore(PENDING_STORE,{keyPath:"key"})};
  request.onsuccess=()=>resolve(request.result);
  request.onerror=()=>reject(request.error||new Error("IndexedDB open failed"));
  request.onblocked=()=>reject(new Error("IndexedDB upgrade blocked"));
 }).catch(error=>{pendingDbPromise=null;throw error});
 return pendingDbPromise;
}
async function writePending(key,item){
 let stored=false;
 try{const db=await openPendingDb();await new Promise((resolve,reject)=>{const tx=db.transaction(PENDING_STORE,"readwrite");tx.objectStore(PENDING_STORE).put({key,item});tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||new Error("IndexedDB write aborted"))});stored=true}catch(error){console.warn("IndexedDB pending write fallback",error)}
 try{localStorage.setItem(key,JSON.stringify(item));stored=true}catch(error){if(!stored)throw error}
 if(!stored)throw new Error("অফলাইন ডেটা সংরক্ষণ করা যায়নি");
}
async function readPending(key){
 try{const db=await openPendingDb();const item=await new Promise((resolve,reject)=>{const tx=db.transaction(PENDING_STORE,"readonly"),request=tx.objectStore(PENDING_STORE).get(key);request.onsuccess=()=>resolve(request.result?request.result.item:null);request.onerror=()=>reject(request.error)});if(item)return item}catch(error){console.warn("IndexedDB pending read fallback",error)}
 const raw=localStorage.getItem(key);if(!raw)return null;
 const item=JSON.parse(raw);
 try{await writePending(key,item)}catch(error){console.warn("Pending data migration deferred",error)}
 return item;
}
async function removePendingIfMatches(key,expected){
 let idbChecked=false;
 try{
  const db=await openPendingDb();
  await new Promise((resolve,reject)=>{
   const tx=db.transaction(PENDING_STORE,"readwrite"),store=tx.objectStore(PENDING_STORE),request=store.get(key);
   request.onsuccess=()=>{
    const current=request.result&&request.result.item;
    const matches=current&&(expected.snapshotId?current.snapshotId===expected.snapshotId:!current.snapshotId&&current.createdAt===expected.createdAt);
    if(matches)store.delete(key);
   };
   request.onerror=()=>reject(request.error);
   tx.oncomplete=()=>{idbChecked=true;resolve()};
   tx.onerror=()=>reject(tx.error);
   tx.onabort=()=>reject(tx.error||new Error("IndexedDB conditional delete aborted"));
  });
 }catch(error){console.warn("IndexedDB pending conditional delete fallback",error)}
 try{
  const raw=localStorage.getItem(key);
  if(raw){
   const current=JSON.parse(raw);
   const matches=current&&(expected.snapshotId?current.snapshotId===expected.snapshotId:!current.snapshotId&&current.createdAt===expected.createdAt);
   if(matches)localStorage.removeItem(key);
  }
 }catch(error){if(!idbChecked)throw error;console.warn("Pending local mirror cleanup deferred",error)}
}
async function getCurrentUserId(){const session=await getSession();return session&&session.user?session.user.id:null}
function createPendingSnapshotId(){
 try{if(window.crypto&&typeof window.crypto.randomUUID==="function")return window.crypto.randomUUID()}catch(_){}
 return Date.now().toString(36)+"-"+Math.random().toString(36).slice(2)+"-"+Math.random().toString(36).slice(2);
}
async function enqueuePendingState(state,blocked){
 const userId=await getCurrentUserId();if(!userId)throw new Error("অফলাইন পরিবর্তন সংরক্ষণের জন্য আগে লগইন করুন");
 const baselineKey="mess-manager-cloud-baseline-v1:"+String(userId);let baseline=null;
 try{baseline=JSON.parse(localStorage.getItem(baselineKey)||"null")}catch(_){}
 const key=pendingKey(userId),item={userId,snapshotId:createPendingSnapshotId(),createdAt:new Date().toISOString(),state:JSON.parse(JSON.stringify(state)),blocked:false,baseRevision:Number(baseline&&baseline.revision)||revision,baseSnapshot:baseline&&typeof baseline.snapshot==="string"?baseline.snapshot:null};
 await writePending(key,item);
 return {pending:true,createdAt:item.createdAt};
}
async function getPendingSyncInfo(){
 const userId=await getCurrentUserId();if(!userId)return {pending:false,count:0};
 try{const item=await readPending(pendingKey(userId));return item?{pending:true,count:1,createdAt:item.createdAt,blocked:!!item.blocked}:{pending:false,count:0,blocked:false}}
 catch(_){return {pending:true,count:1,corrupt:true}}
}
function mergePendingSnapshots(base,local,remote){
 const out={},tombstoneAction="__SYNC_TOMBSTONE__";
 const remoteHistory=remote.history||[],localHistory=local.history||[];
 const mergedHistory=remoteHistory.concat(localHistory.filter(x=>!remoteHistory.some(y=>JSON.stringify(y)===JSON.stringify(x))));
 for(const key of ["members","deposits","expenses","meals"]){
  const b=base[key]||[],l=local[key]||[],r=remote[key]||[],ids=[],seen=new Set(),bm=new Map(),lm=new Map(),rm=new Map();
  [b,l,r].forEach(rows=>rows.forEach(x=>{const id=String(x.id);if(!seen.has(id)){seen.add(id);ids.push(id)}}));
  b.forEach(x=>bm.set(String(x.id),x));l.forEach(x=>lm.set(String(x.id),x));r.forEach(x=>rm.set(String(x.id),x));
  out[key]=[];
  ids.forEach(id=>{
   const bv=bm.get(id),lv=lm.get(id),rv=rm.get(id);
   const lc=JSON.stringify(lv)===JSON.stringify(bv),rc=JSON.stringify(rv)===JSON.stringify(bv);
   let chosen;
   if(bv&&(!lv||!rv)){
    // A deletion on either device wins over a concurrent edit. Keep a durable
    // hidden tombstone so a later stale snapshot cannot resurrect this ID.
    chosen=undefined;
    const already=mergedHistory.some(x=>x.action===tombstoneAction&&x.type===key&&String(x.recordId)===id);
    if(!already)mergedHistory.push({id:"tombstone:"+key+":"+id,action:tombstoneAction,type:key,recordId:id,at:new Date().toISOString(),before:bv,after:null});
   }else if(lc)chosen=rv;
   else if(rc)chosen=lv;
   else if(!lv)chosen=rv;
   else if(!rv)chosen=lv;
   else chosen=(Date.parse(rv.updatedAt||"")||0)>(Date.parse(lv.updatedAt||"")||0)?rv:lv;
   if(chosen)out[key].push(chosen);
  });
 }
 for(const k of ["month","preparerName","settings"])out[k]=JSON.stringify(local[k])===JSON.stringify(base[k])?remote[k]:local[k];
 out.nextId=Math.max(Number(local.nextId)||1,Number(remote.nextId)||1);
 out.history=mergedHistory.filter(x=>x.action===tombstoneAction).concat(mergedHistory.filter(x=>x.action!==tombstoneAction).slice(-500));
 return out;
}
async function flushPendingState(currentState){
 const userId=await getCurrentUserId();if(!userId)return {synced:false,reason:"no-session"};
 const key=pendingKey(userId);let item;
 try{item=await readPending(key)}catch(_){throw new Error("অপেক্ষমাণ অফলাইন ডেটা পড়া যাচ্ছে না; ব্যাকআপ নিয়ে সহায়তা নিন")}
 if(!item)return {synced:false,pending:false};
 if(item.userId!==userId)throw new Error("অন্য অ্যাকাউন্টের অপেক্ষমাণ ডেটা সিঙ্ক করা যাবে না");
 // On login the app's persisted state is newer than an older queued snapshot
 // if the user made another change just before closing the app.
 if(currentState&&typeof currentState==="object"&&!Array.isArray(currentState)){
  item.state=JSON.parse(JSON.stringify(currentState));
  // Persist the freshest local state before attempting network writes so a
  // second failure cannot leave an older queued snapshot behind.
  await writePending(key,item);
 }
 if(!item.state||!Array.isArray(item.state.members)||!Array.isArray(item.state.meals))throw new Error("অপেক্ষমাণ ডেটার কাঠামো সঠিক নয়");
 if(Number(item.baseRevision)!==revision){
  const remote=await pullState(),baselineKey="mess-manager-cloud-baseline-v1:"+String(userId);let baseRecord=null;
  try{baseRecord=JSON.parse(localStorage.getItem(baselineKey)||"null")}catch(_){}
  const baseSnapshot=item.baseSnapshot||(baseRecord&&baseRecord.snapshot);
  if(!baseSnapshot){
   // Older queued data may not have a common ancestor. Never overwrite newer
   // server data blindly; keep the queue for a later automatic retry.
   const conflict=new Error("পুরোনো Offline পরিবর্তনের ভিত্তি অনুপস্থিত; ডেটা নিরাপদে রাখা হয়েছে");
   conflict.code="SYNC_CONFLICT";throw conflict;
  }
  const base=JSON.parse(baseSnapshot),remoteState=remote.data||remote,merged=mergePendingSnapshots(base,item.state,remoteState);
  item.state=merged;item.baseRevision=Number(remote.revision)||revision;item.baseSnapshot=JSON.stringify(remoteState);item.blocked=false;await writePending(key,item);
 }
 const result=await pushState(item.state);
 // Remove only if no newer snapshot replaced this one while the request was running.
 await removePendingIfMatches(key,item);
 return {synced:true,result};
}
async function getAuditLog(limit=50,beforeId=null){
 const profile=await getMyProfile();if(!profile||profile.role!=="admin"||profile.status!=="active")throw new Error("শুধু সক্রিয় Admin Audit Log দেখতে পারবেন");
 const safeLimit=Math.max(1,Math.min(100,Number(limit)||50));
 let query=requireClient().from("mess_audit_log").select("id,actor_user_id,actor_role,actor_name,action,record_type,record_id,before_data,after_data,revision,created_at").order("id",{ascending:false}).limit(safeLimit);
 if(beforeId!==null&&beforeId!==undefined)query=query.lt("id",Number(beforeId));
 const {data,error}=await query;if(error)throw error;return data||[];
}
async function getPendingSyncReview(){
 const profile=await getMyProfile();if(!profile||profile.role!=="admin"||profile.status!=="active")throw new Error("শুধু সক্রিয় Admin অপেক্ষমাণ পরিবর্তন Review করতে পারবেন");
 const userId=await getCurrentUserId();if(!userId)throw new Error("আবার Login করুন");
 const item=await readPending(pendingKey(userId));if(!item)return {pending:false};
 const remote=await pullState();
 const valid=item.state&&Array.isArray(item.state.members)&&Array.isArray(item.state.meals)&&Array.isArray(item.state.deposits)&&Array.isArray(item.state.expenses);
 return {pending:true,snapshotId:item.snapshotId||null,createdAt:item.createdAt||null,blocked:!!item.blocked,baseRevision:Number(item.baseRevision)||0,currentRevision:Number(remote.revision)||0,canApprove:!!valid&&Number(item.baseRevision)===Number(remote.revision),state:valid?item.state:null,current:remote.data};
}
async function approvePendingSync(){
 const profile=await getMyProfile();if(!profile||profile.role!=="admin"||profile.status!=="active")throw new Error("শুধু সক্রিয় Admin পরিবর্তন Approve করতে পারবেন");
 const userId=await getCurrentUserId();if(!userId)throw new Error("আবার Login করুন");
 const key=pendingKey(userId),item=await readPending(key);if(!item)throw new Error("কোনো অপেক্ষমাণ পরিবর্তন নেই");
 const remote=await pullState();
 if(Number(item.baseRevision)!==Number(remote.revision))throw new Error("সার্ভারের Revision বদলেছে। নিরাপদে Approve করা যাচ্ছে না; আগে দুই হিসাব মিলিয়ে নিন।");
 if(!item.state||!Array.isArray(item.state.members)||!Array.isArray(item.state.meals)||!Array.isArray(item.state.deposits)||!Array.isArray(item.state.expenses))throw new Error("অপেক্ষমাণ ডেটার কাঠামো সঠিক নয়");
 const result=await pushState(item.state);
 await removePendingIfMatches(key,item);
 return {approved:true,revision:result.revision};
}
async function rejectPendingSync(){
 const profile=await getMyProfile();if(!profile||profile.role!=="admin"||profile.status!=="active")throw new Error("শুধু সক্রিয় Admin পরিবর্তন Reject করতে পারবেন");
 const userId=await getCurrentUserId();if(!userId)throw new Error("আবার Login করুন");
 const key=pendingKey(userId),item=await readPending(key);if(!item)return {rejected:false};
 await removePendingIfMatches(key,item);
 return {rejected:true};
}
const PERMISSION_KEYS = Object.freeze([
 "dashboard_view","members_view","members_manage","meals_view","meals_add","meals_edit","meals_delete",
 "deposits_view","deposits_add","deposits_edit","deposits_delete","expenses_view","expenses_add","expenses_edit","expenses_delete",
 "reports_view","backup_export","settings_manage"
]);
async function getMyPermissions(){
 const c=requireClient(),{data:{user},error:userError}=await c.auth.getUser();if(userError)throw userError;if(!user)throw new Error("আবার Login করুন");
 const {data,error}=await c.from("mess_user_permissions").select("permissions").eq("user_id",user.id).maybeSingle();
 if(error)throw error;return data&&data.permissions&&typeof data.permissions==="object"?data.permissions:{};
}
async function getUserPermissions(userId){
 const c=requireClient(),{data:{user},error:userError}=await c.auth.getUser();if(userError)throw userError;if(!user)throw new Error("আবার Login করুন");
 const target=String(userId||user.id);if(target!==user.id){const profile=await getMyProfile();if(!profile||profile.role!=="admin"||profile.status!=="active")throw new Error("শুধু সক্রিয় Admin অন্যের অনুমতি দেখতে পারবেন");}
 const {data,error}=await c.from("mess_user_permissions").select("user_id,permissions,updated_by,updated_at").eq("user_id",target).maybeSingle();
 if(error)throw error;return data||{user_id:target,permissions:{},updated_by:null,updated_at:null};
}
async function setUserPermissions(userId,permissions){
 const c=requireClient(),{data:{user},error:userError}=await c.auth.getUser();if(userError)throw userError;if(!user)throw new Error("আবার Login করুন");
 const profile=await getMyProfile();if(!profile||profile.role!=="admin"||profile.status!=="active")throw new Error("শুধু সক্রিয় Admin অনুমতি পরিবর্তন করতে পারবেন");
 if(!userId||!permissions||typeof permissions!=="object"||Array.isArray(permissions))throw new Error("অনুমতির তথ্য সঠিক নয়");
 const safe={};for(const key of PERMISSION_KEYS){if(Object.prototype.hasOwnProperty.call(permissions,key)){if(typeof permissions[key]!=="boolean")throw new Error("অনুমতির মান true/false হতে হবে");safe[key]=permissions[key];}}
 for(const key of Object.keys(permissions)){if(!PERMISSION_KEYS.includes(key))throw new Error("অজানা permission key: "+key);}
 const {data,error}=await c.from("mess_user_permissions").upsert({user_id:String(userId),permissions:safe,updated_by:user.id,updated_at:new Date().toISOString()},{onConflict:"user_id"}).select("user_id,permissions,updated_by,updated_at").single();
 if(error)throw error;return data;
}
async function listProfiles(){const {data,error}=await requireClient().from("mess_profiles").select("user_id,email,name,phone,role,status,created_at").order("created_at",{ascending:true});if(error)throw error;return data||[]}
async function updateProfile(userId,changes){
 const safe={};
 if(typeof changes.name==="string")safe.name=changes.name.trim();
 if(typeof changes.phone==="string")safe.phone=changes.phone.trim();
 if(typeof changes.profile_image==="string")safe.profile_image=changes.profile_image;
 if(changes.role==="admin"||changes.role==="user")safe.role=changes.role;
 if(["active","pending","disabled"].includes(changes.status))safe.status=changes.status;
 if(!Object.keys(safe).length)throw new Error("কোনো তথ্য দেওয়া হয়নি");
 const {data,error}=await requireClient().from("mess_profiles").update(safe).eq("user_id",userId).select("user_id,email,name,phone,profile_image,role,status").maybeSingle();
 if(error)throw error;
 if(!data)throw new Error("প্রোফাইল আপডেট হয়নি—Admin অনুমতি ও SQL migration পরীক্ষা করুন");
 return data;
}
async function uploadProfileImage(file){
 if(!file||!/^image\/(jpeg|png|webp)$/.test(file.type))throw new Error("JPG, PNG বা WebP ছবি নির্বাচন করুন");
 const c=requireClient(),{data:{user},error:userError}=await c.auth.getUser();if(userError)throw userError;if(!user)throw new Error("আবার Login করুন");
 const image=await new Promise((resolve,reject)=>{
  const reader=new FileReader();reader.onerror=()=>reject(new Error("ছবি পড়া যায়নি"));reader.onload=()=>{
   const img=new Image();img.onerror=()=>reject(new Error("ছবিটি খোলা যায়নি"));img.onload=()=>{
    const scale=Math.min(1,512/Math.max(img.width,img.height)),canvas=document.createElement("canvas");
    canvas.width=Math.max(1,Math.round(img.width*scale));canvas.height=Math.max(1,Math.round(img.height*scale));
    canvas.getContext("2d").drawImage(img,0,0,canvas.width,canvas.height);
    canvas.toBlob(blob=>blob?resolve(blob):reject(new Error("ছবি প্রস্তুত করা যায়নি")),"image/jpeg",.82);
   };img.src=reader.result;
  };reader.readAsDataURL(file);
 });
 const path=user.id+"/avatar.jpg",bucket=c.storage.from("profile-images");
 const {error}=await bucket.upload(path,image,{contentType:"image/jpeg",upsert:true,cacheControl:"3600"});if(error)throw error;
 const {data}=bucket.getPublicUrl(path);
 return data.publicUrl+"?v="+Date.now();
}
function subscribe(cb){const c=requireClient();if(channel)c.removeChannel(channel);if(permissionRpcAvailable===false){channel=c.channel("mess-state-live-legacy").on("postgres_changes",{event:"UPDATE",schema:"public",table:"mess_state",filter:"id=eq.1"},p=>{if(p.new&&Number(p.new.revision)>revision){revision=Number(p.new.revision);cb(p.new)}}).subscribe();return channel}channel=c.channel("mess-state-live").on("postgres_changes",{event:"UPDATE",schema:"public",table:"mess_state_events",filter:"id=eq.1"},async p=>{if(p.new&&Number(p.new.revision)>revision){try{const latest=await pullState();cb(latest)}catch(error){console.warn("Filtered realtime refresh failed",error)}}}).subscribe();return channel}
function assertMultiMessClientEnabled(){
 if(!window.MessMultiMess||!window.MessMultiMess.isEnabled())throw new Error("Multi-Mess is disabled; Single-Mess remains authoritative");
}
async function listMyMessMemberships(){
 assertMultiMessClientEnabled();
 const c=requireClient(),{data:{user},error:userError}=await c.auth.getUser();
 if(userError)throw userError;if(!user)throw new Error("আবার Login করুন");
 const {data,error}=await c.from("mess_memberships")
  .select("mess_id,role,status,permissions,joined_at,messes(name)")
  .eq("user_id",user.id).eq("status","active").order("joined_at",{ascending:true});
 if(error)throw error;return data||[];
}
async function getTenantState(messId){
 assertMultiMessClientEnabled();
 if(!messId)throw new Error("মেস নির্বাচন সঠিক নয়");
 const {data,error}=await requireClient().rpc("mess_get_tenant_state",{p_mess_id:messId});
 if(error)throw error;return data;
}
async function pushTenantState(messId,data,revision){
 assertMultiMessClientEnabled();
 if(!messId||!data||typeof data!=="object"||Array.isArray(data)||!Number.isInteger(Number(revision)))throw new Error("Tenant state payload invalid");
 const {data:nextRevision,error}=await requireClient().rpc("mess_push_tenant_state",{p_mess_id:messId,p_data:data,p_revision:Number(revision)});
 if(error)throw error;return Number(nextRevision);
}
async function createTenant(name){
 assertMultiMessClientEnabled();
 const {data,error}=await requireClient().rpc("mess_create_tenant",{p_name:String(name||"").trim()});
 if(error)throw error;return data;
}
async function inviteTenantMember(messId,email,role,permissions){
 assertMultiMessClientEnabled();
 const {data,error}=await requireClient().rpc("mess_invite_member",{p_mess_id:messId,p_email:String(email||"").trim(),p_role:role||"user",p_permissions:permissions||{}});
 if(error)throw error;return data;
}
async function acceptTenantInvite(token){
 assertMultiMessClientEnabled();
 const {data,error}=await requireClient().rpc("mess_accept_invite",{p_token:String(token||"")});
 if(error)throw error;return data;
}
async function revokeTenantMembership(messId,userId){
 assertMultiMessClientEnabled();
 const {data,error}=await requireClient().rpc("mess_revoke_membership",{p_mess_id:messId,p_user_id:userId});
 if(error)throw error;return data;
}
async function exportTenantBackup(messId){
 assertMultiMessClientEnabled();
 const {data,error}=await requireClient().rpc("mess_export_backup",{p_mess_id:messId});
 if(error)throw error;return data;
}
async function restoreTenantBackup(messId,backup,expectedRevision){
 assertMultiMessClientEnabled();
 const {data,error}=await requireClient().rpc("mess_restore_backup",{p_mess_id:messId,p_backup:backup,p_expected_revision:Number(expectedRevision)});
 if(error)throw error;return Number(data);
}
async function enqueueTenantOperation(messId,operationId,baseRevision,payload){
 assertMultiMessClientEnabled();
 const {data,error}=await requireClient().rpc("mess_queue_offline_operation",{p_mess_id:messId,p_op_id:operationId,p_base_revision:Number(baseRevision),p_payload:payload});
 if(error)throw error;return data;
}
async function reconcileTenantQueue(messId){
 assertMultiMessClientEnabled();
 const {data,error}=await requireClient().rpc("mess_reconcile_offline_queue",{p_mess_id:messId});
 if(error)throw error;return data||[];
}
window.MessCloud={getConfig,configure,init,signUp,signIn,signOut,resetPassword,getSession,onAuthStateChange,getMyProfile,pullState,pushState,listProfiles,getMyPermissions,getUserPermissions,setUserPermissions,updateProfile,uploadProfileImage,enqueuePendingState,getPendingSyncInfo,flushPendingState,getPendingSyncReview,approvePendingSync,rejectPendingSync,getAuditLog,subscribe,listMyMessMemberships,getTenantState,pushTenantState,createTenant,inviteTenantMember,acceptTenantInvite,revokeTenantMembership,exportTenantBackup,restoreTenantBackup,enqueueTenantOperation,reconcileTenantQueue};
