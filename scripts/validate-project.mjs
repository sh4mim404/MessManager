import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { spawnSync } from "node:child_process";

const root = process.cwd();
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const assert = (condition, message) => {
  if (!condition) throw new Error(message);
};
const pkg = JSON.parse(read("package.json"));
const html = read("www/index.html");
const cloudSource = read("src/cloud-sync.js");
const cloudBundle = read("www/cloud-sync.js");
const sw = read("www/service-worker.js");
const permissionSql = read("supabase/migrations/202612220003_mess_user_permissions.sql");
const permissionEnforcementSql = read("supabase/migrations/202612220004_mess_permission_enforcement.sql");
const serverReadSql = read("supabase/migrations/202612220005_server_read_permissions.sql");

assert(cloudSource === cloudBundle, "src/cloud-sync.js and www/cloud-sync.js differ; run npm run build:plugins.");
assert(sw.includes('const CACHE = "mess-manager-shell-v9";'), "Offline launch changes must invalidate the previously cached app shell and cloud bundle");
assert(sw.includes("await cache.add(SUPABASE_SCRIPT)"), "Supabase client must be cached for offline session restoration");
assert(sw.includes("url.origin === SUPABASE_ORIGIN") && sw.includes("cache.match(SUPABASE_SCRIPT)"), "Cached Supabase client must be served offline");
assert(html.includes('src="\' + esc(m.photo) + \'"'), "Member photo URLs must be HTML-attribute escaped to prevent stored markup injection");
console.log("✓ Browser cloud bundle matches source");
assert(html.includes('id="header-profile"') && html.includes('onclick="goTab(\'my-profile\')"'), "Every authenticated page must expose the profile avatar shortcut");
assert(!html.includes('{ id: "my-profile", label: "প্রোফাইল"'), "Profile must not occupy a separate bottom navigation tab");
assert(html.includes('function previewMyProfilePhoto(input)') && html.includes('function uploadMyProfilePhoto()'), "Profile photo must support click-to-preview and upload");
assert(html.includes('function settingsHtml()') && !html.includes('ডেটা ও স্টোরেজ'), "Settings must not show unnecessary local storage statistics");
assert(html.includes('স্বয়ংক্রিয় Sync অপেক্ষমাণ') && !html.includes('Admin review দরকার'), "Offline status must not direct users to manual Admin review");
assert(cloudSource.includes('baseSnapshot:baseline&&typeof baseline.snapshot==="string"?baseline.snapshot:null'), "Offline queue must retain its three-way merge baseline");
assert(cloudSource.includes('item.baseSnapshot||(baseRecord&&baseRecord.snapshot)'), "Pending sync must automatically merge against its captured baseline");
assert(html.includes('function retryPendingCloudSync()') && html.includes('window.addEventListener("focus",retryPendingCloudSync)'), "Pending sync must retry automatically on reconnect and focus");
console.log("✓ Automatic offline sync, simplified settings, and profile avatar UX regression invariants");


assert(cloudSource.includes("async function getPendingSyncReview()"), "Missing Admin pending review API");
assert(cloudSource.includes("async function approvePendingSync()"), "Missing guarded pending approval API");
assert(cloudSource.includes("async function rejectPendingSync()"), "Missing pending rejection API");
assert(cloudSource.includes("Number(item.baseRevision)!==Number(remote.revision)"), "Pending approval must reject stale revisions");
assert(!html.includes("function pendingReviewHtml()") && !html.includes("cloudApprovePending()") && !html.includes("cloudRejectPending()"), "Manual Admin review controls must be removed from the UI");
assert(cloudSource.includes("async function getUserPermissions(userId)"), "Missing getUserPermissions API");
assert(cloudSource.includes("async function setUserPermissions(userId,permissions)"), "Missing setUserPermissions API");
assert(cloudSource.includes("PERMISSION_KEYS.includes(key)"), "Permission API must reject unknown keys");
assert(permissionSql.includes("alter table public.mess_user_permissions enable row level security"), "Permission table must enable RLS");
assert(permissionSql.includes("p.permissions -> permission_key = 'true'::jsonb"), "Permission lookup must default-deny");
assert(permissionSql.includes("mess_protect_last_active_admin"), "Last active Admin protection is missing");
assert(cloudSource.includes("async function getMyPermissions()"), "Missing current-user permission loader");
assert(cloudSource.includes("snapshotId:createPendingSnapshotId()"), "Pending sync snapshots must have unique IDs");
assert(cloudSource.includes("expected.snapshotId?current.snapshotId===expected.snapshotId"), "Pending sync cleanup must preserve a newer snapshot");
assert(cloudSource.includes("!current.snapshotId&&current.createdAt===expected.createdAt"), "Legacy pending snapshots must use guarded timestamp matching");
assert(cloudSource.includes("async function removePendingIfMatches(key,expected)"), "Pending cleanup must compare-and-delete atomically");
assert(cloudSource.includes("tx.objectStore(PENDING_STORE),request=store.get(key)"), "Pending cleanup must read within the IndexedDB write transaction");
assert(cloudSource.includes("getMyPermissions,getUserPermissions"), "Current-user permission loader is not exported");
assert(permissionEnforcementSql.includes("mess_enforce_state_permissions"), "Database permission trigger is missing");
assert(permissionEnforcementSql.includes("mess_json_array_change_allowed"), "Array-level add/edit/delete enforcement is missing");
assert(permissionEnforcementSql.includes("active members update permitted mess state"), "Active-member update policy is missing");
assert(permissionEnforcementSql.includes("backup_restore"), "Backup restore permission is not enforced");
assert(serverReadSql.includes("mess_get_permitted_state"), "Filtered server-side state read RPC is missing");
assert(serverReadSql.includes("mess_push_permitted_state"), "Permission-aware server-side state write RPC is missing");
assert(serverReadSql.includes("revoke select, insert, update, delete on public.mess_state from anon, authenticated"), "Direct raw state access must be revoked");
assert(serverReadSql.includes("mess_state_events"), "Safe revision-only realtime event table is missing");
assert(serverReadSql.includes("mess_merge_permitted_array"), "Hidden array rows must be preserved by permission-aware merge");
assert(serverReadSql.includes("mess_filter_permitted_history"), "History must be filtered by domain read permissions");
assert(serverReadSql.includes("mess_get_dashboard_summary"), "Dashboard-only users must receive aggregate summary data, not raw ledger arrays");
assert(serverReadSql.includes("create or replace function public.mess_enforce_state_permissions()") && serverReadSql.includes("((old.data -> 'settings') - 'lastBackupAt'::text)"), "Legacy state trigger must safely support RPC updates with pinned search path");
assert(serverReadSql.includes("'dashboard', case when can_dashboard then public.mess_get_dashboard_summary() else null end"), "Filtered state must attach a dashboard summary only when granted");
assert(serverReadSql.includes("'meals','[]'::jsonb") && serverReadSql.includes("'expenses','[]'::jsonb"), "Dashboard summary must not include raw transaction arrays");
const pushRpcStart = serverReadSql.indexOf("create or replace function public.mess_push_permitted_state(");
const pushRpcEnd = serverReadSql.indexOf("-- Remove direct row access.", pushRpcStart);
const pushRpcSql = serverReadSql.slice(pushRpcStart, pushRpcEnd);
assert(!pushRpcSql.includes("can_backup"), "Write RPC must not reference an undeclared backup variable");
assert(!pushRpcSql.includes("or public.mess_has_permission('dashboard_view') or can_export"), "Dashboard-only permission must not cause redacted domain arrays to be treated as edits");
assert(html.includes("dashboardSummary=d.dashboard"), "Client must retain the aggregate dashboard separately from editable state arrays");
assert(html.includes("S.tab===\"home\"&&S.dashboardSummary"), "Home screen must render the server aggregate for dashboard-only users");
assert(html.includes("canOpenMemberProfiles=cloudCanViewTab(\"members\")"), "Dashboard-only users must not receive clickable member profile links");
assert(html.includes("var quickActions=[];") && html.includes("if(cloudCanViewTab(\"meals\"))quickActions.push"), "Dashboard quick actions must be permission-filtered");
assert(serverReadSql.includes("before_value := before_value - 'deposits' - 'meals' - 'linkedExpenses'"), "Member history must not expose linked finance records without their permissions");
assert(serverReadSql.includes("এই তালিকায় নতুন তথ্য যোগ করার অনুমতি নেই"), "Unauthorized array additions must be rejected");
assert(html.includes("cloudRequirePermission"), "Client permission guards are missing");
assert(html.includes("cloudCanViewTab"), "View permission navigation guards are missing");
const permissionRefreshStart = html.indexOf("async function cloudRefreshPermissions()");
const permissionRefreshEnd = html.indexOf("document.addEventListener(\"visibilitychange\"", permissionRefreshStart);
const permissionRefreshSource = html.slice(permissionRefreshStart, permissionRefreshEnd);
assert(permissionRefreshSource.includes("var refreshUserId=S.cloudSession.user&&S.cloudSession.user.id;"), "Permission refresh must capture the initiating account ID");
assert(permissionRefreshSource.includes("S.cloudSession.user.id!==refreshUserId"), "Permission refresh must reject results from a previous account");
assert(permissionRefreshSource.includes("profile.user_id!==refreshUserId"), "Permission refresh must verify the returned profile belongs to the initiating account");
assert(permissionRefreshSource.includes("cloudRefreshPermissions();"), "A newly logged-in account must retry permission refresh after an older request completes");
console.log("✓ Permission refresh account-switch race regression invariants");
 
// Session restoration must finish before the login gate can render.
assert(html.includes("var cloudSessionRestoring = true;"), "App startup must begin in session-restoration state");
assert(html.includes("function restoreCachedCloudSession(session)") && html.includes("S.cloudReady=true;cloudOfflineMode=true"), "A previously authenticated account must open its cached app data offline");
assert(html.includes("mess-manager-offline-profile-v1:") && html.includes("mess-manager-offline-permissions-v1:"), "Offline account profile and permissions must be cached per account");
assert(cloudSource.includes("async function getCurrentUserId(){const session=await getSession();return session&&session.user?session.user.id:null}"), "Pending offline writes must identify the persisted local session without requiring a network user lookup");
assert(cloudSource.includes("function getStoredSession()") && cloudSource.includes("localStorage.getItem(\"sb-\"+ref+\"-auth-token\""), "Offline startup must recover the locally persisted Supabase session");
const renderStart = html.indexOf("function render()");
const restoreGuard = html.indexOf("if(cloudSessionRestoring)", renderStart);
const authGate = html.indexOf('if(document.body.dataset.cloudGate==="auth")', renderStart);
assert(renderStart >= 0 && restoreGuard > renderStart && authGate > restoreGuard, "Session-restoration screen must render before the login/signup gate");
assert(html.includes('window.MessCloud.getSession().then(async function(session){'), "Startup must await the persisted cloud session");
assert(html.includes("cloudSessionRestoring=false;\n          render();"), "Successful session restoration must release the loading screen before rendering");
assert(html.includes("Session restoration failed"), "Session restoration failures must be handled and release the loading screen");
assert(html.includes("cloudSessionRestoring=false;\n        render();"), "No-cloud-config startup must release the loading screen");
console.log("✓ Session restoration loading gate regression invariants");
 
// Deposit edit and history-clear feature regression invariants.
assert(html.includes('function depositsHtml(data)'), "Deposit screen renderer is missing");
assert(html.includes('ui.editingDepositId != null ? S.deposits.find'), "Deposit edit mode must load the selected deposit");
assert(html.includes('editing ? "✏️ জমার তথ্য বদলান" : "💰 নতুন জমা"'), "Deposit form must clearly distinguish edit and add modes");
assert(html.includes('onclick="cancelEditDeposit()"'), "Deposit edit mode must provide a cancel action");
assert(html.includes('cloudHasPermission("deposits_edit")&&cloudCanMutateRecord(S.deposits.find(function(x){return x.id===d.depositId;}))') && html.includes("startEditDeposit("), "Deposit edit action must be permission- and ownership-gated");
assert(html.includes('cloudRequirePermission(ui.editingDepositId!=null ? "deposits_edit" : "deposits_add")'), "Deposit save must enforce add/edit permission separately");
assert(html.includes('var before = cloneData(dep); Object.assign(dep,payload); logHistory("সম্পাদনা","জমা",before,dep'), "Deposit edits must preserve before/after history");
assert(html.includes('function clearHistory()'), "History clear action is missing");
assert(html.includes('if (!cloudRequirePermission("settings_manage")) return;'), "History clear must require settings permission");
assert(html.includes('if (!(S.history || []).length)'), "History clear must safely handle empty history");
assert(html.includes('if (!confirm("') && html.includes("সদস্য, মিল, জমা ও খরচের মূল তথ্য অক্ষত থাকবে") && html.includes("এই কাজটি ফিরিয়ে আনা যাবে না"), "History clear must warn that only activity history is removed and cannot be undone");
assert(html.includes('S.history = (S.history || []).filter(function(x) { return x.action === "__SYNC_TOMBSTONE__"; }); saveState(); render(); showToast("কার্যক্রমের ইতিহাস মুছে ফেলা হয়েছে")'), "History clear must preserve hidden sync tombstones while clearing visible history");
console.log("✓ Deposit editing and history clearing regression invariants");
assert(html.includes('function restoreHistoryRecord(historyId)'), "Admin per-record restore handler is missing");
assert(html.includes('x.action === "মুছুন"') && html.includes('onclick="restoreHistoryRecord('), "Deleted history entries must expose a restore action");
assert(html.includes('entry.type==="সদস্য"') && html.includes('snapshot.linkedExpenses'), "Restoring a deleted member must restore linked ledger rows and payer links");
assert(html.includes('S.cloudProfile.role!=="admin"||S.cloudProfile.status!=="active"'), "Member deletion must be Admin-only in the UI");
assert(html.includes('S.cloudProfile.role !== "admin" ? "" :') || html.includes('S.cloudProfile.role !== "admin") ? "" :'), "User member list must hide the delete action");
const memberRestoreSql = read("supabase/migrations/202612230002_admin_restore_and_member_delete_guard.sql");
assert(memberRestoreSql.includes("সদস্য মুছে ফেলার অনুমতি শুধু Admin-এর আছে"), "Database must enforce Admin-only member deletion");
assert(memberRestoreSql.includes("mess_owned_array_change_allowed"), "Member delete restriction must preserve existing record ownership enforcement");
console.log("✓ Admin per-record restore and Admin-only member deletion regression invariants");




// Permission enforcement and account-isolation regression invariants.
assert(cloudSource.includes('if(!profile||profile.role!=="admin"||profile.status!=="active")throw new Error("শুধু সক্রিয় Admin অনুমতি পরিবর্তন করতে পারবেন")'), "Only an active Admin may change another user's permissions");
assert(cloudSource.includes('if(target!==user.id){const profile=await getMyProfile();if(!profile||profile.role!=="admin"||profile.status!=="active")'), "Reading another user's permissions must require an active Admin");
assert(cloudSource.includes('if(!user)throw new Error("আবার Login করুন")'), "Permission APIs must reject unauthenticated sessions");
assert(cloudSource.includes('if(!PERMISSION_KEYS.includes(key))throw new Error("অজানা permission key: "+key)'), "Unknown permission keys must be rejected");
assert(cloudSource.includes('if(typeof permissions[key]!=="boolean")throw new Error("অনুমতির মান true/false হতে হবে")'), "Permission values must be strict booleans");
assert(permissionSql.includes("p.permissions -> permission_key = 'true'::jsonb"), "Missing permission records must default to deny");
assert(permissionEnforcementSql.includes("if not public.mess_is_active()"), "Inactive accounts must be blocked by the database trigger");
assert(permissionEnforcementSql.includes("if not public.mess_has_permission('members_manage')"), "Member changes must require members_manage");
assert(permissionEnforcementSql.includes("'meals_add','meals_edit','meals_delete'"), "Meal changes must be split by operation");
assert(permissionEnforcementSql.includes("'deposits_add','deposits_edit','deposits_delete'"), "Deposit changes must be split by operation");
assert(permissionEnforcementSql.includes("'expenses_add','expenses_edit','expenses_delete'"), "Expense changes must be split by operation");

// Permission Matrix audit: client and database must honor explicit User grants.
const permissionMatrixAuditSql = read("supabase/migrations/20261223112506_permission_matrix_enforcement.sql");
const permissionGateStart = html.indexOf("function cloudHasPermission(key){");
const permissionGateEnd = html.indexOf("function cloudRequirePermission", permissionGateStart);
const permissionGate = html.slice(permissionGateStart, permissionGateEnd);
assert(permissionGateStart >= 0 && permissionGateEnd > permissionGateStart, "Permission gate must exist");
assert(!/members_manage|meals_\(add\|edit\|delete\)/.test(permissionGate), "Client must not auto-grant write permissions to Users");
assert(permissionGate.includes("return cloudPermissionCache[key]===true"), "User permissions must require an explicit true grant");
assert(permissionMatrixAuditSql.includes("p.permissions -> permission_key = 'true'::jsonb"), "Database permission lookup must default-deny missing/false grants");
assert(permissionMatrixAuditSql.includes("mess_authorized_owned_array_change_allowed"), "Database trigger must enforce per-operation permission and record ownership");
assert(permissionMatrixAuditSql.includes("'meals_add','meals_edit','meals_delete'") && permissionMatrixAuditSql.includes("'deposits_add','deposits_edit','deposits_delete'") && permissionMatrixAuditSql.includes("'expenses_add','expenses_edit','expenses_delete'"), "Database trigger must enforce separate add/edit/delete permissions");
assert(permissionMatrixAuditSql.includes("সদস্য মুছে ফেলার অনুমতি শুধু Admin-এর আছে"), "Only Admin may delete members");
assert(html.includes('(শুধু Admin)') && html.includes('["backup_restore","ব্যাকআপ Restore"]') && html.includes('var adminOnly=item[0]==="backup_restore"') && html.includes("adminOnly?' disabled':''"), "Backup restore must be visibly Admin-only in the permission editor");
assert(html.includes('if(!cloudRequirePermission("members_manage"))return;var m=memberById(id)'), "Member edit entry point must check permission");
assert(html.includes('if(!cloudRequirePermission("expenses_edit"))return;'), "Expense edit entry point must check permission");
assert(html.includes('var canManageMembers=cloudHasPermission("members_manage")') && html.includes('if (editing && canManageMembers)'), "Member add/edit forms must be hidden without members_manage");
assert(html.includes('var canSubmitExpense=cloudHasPermission(editing?"expenses_edit":"expenses_add")'), "Expense form must be hidden without the relevant add/edit permission");
assert(html.includes('var canSubmitDeposit=cloudHasPermission(editing?"deposits_edit":"deposits_add")'), "Deposit form must be hidden without the relevant add/edit permission");
assert(html.includes('if(key==="backup_restore")return false;') && html.includes('var canRestore=!S.cloudSession||(S.cloudProfile&&S.cloudProfile.role==="admin"'), "Backup restore must remain Admin-only in client permissions and settings");
assert(html.includes('var mealRow=S.meals.find') && html.includes('var canDecreaseMeal=canMutateMeal&&cloudHasPermission(c<=0.5?"meals_delete":"meals_edit")'), "Meal controls must respect per-operation permissions and record ownership");
assert(!cloudSource.includes('"backup_restore","settings_manage","user_management","approval_manage"'), "Unsupported or Admin-only permissions must not be grantable through the User permission API");
console.log("✓ Permission Matrix frontend and database enforcement regression invariants");

console.log("✓ Permission API, UI guards and database enforcement invariants");
console.log("✓ Default-deny, active-admin, account and domain permission regression invariants");

// Account switching and offline conflict safety invariants.
assert(cloudSource.includes('await c.auth.signOut({scope:"local"})'), "Logout must clear the current local auth session");
assert(cloudSource.includes("clearPersistedAuth();revision=0;"), "Logout must clear persisted auth state and reset the revision");
assert(cloudSource.includes('if(item.userId!==userId)throw new Error("অন্য অ্যাকাউন্টের অপেক্ষমাণ ডেটা সিঙ্ক করা যাবে না")'), "Pending data must never sync under a different account");
assert(!cloudSource.includes("if(item.blocked)return {synced:false,pending:true,blocked:true}"), "Blocked offline snapshots must be re-evaluated when a baseline becomes available");
assert(html.includes('async function cloudLoadUsers(){if(!S.cloudProfile||S.cloudProfile.role!=="admin"||S.cloudProfile.status!=="active")'), "User list refresh must require an active Admin");
assert(html.includes('if(!S.cloudProfile||S.cloudProfile.role!=="admin"||S.cloudProfile.status!=="active"){showToast("শুধু সক্রিয় Admin অ্যাকাউন্ট পরিবর্তন করতে পারবেন")'), "Role/status changes must require an active Admin");
assert(cloudSource.includes("if(Number(item.baseRevision)!==revision){") && cloudSource.includes("const baseSnapshot=item.baseSnapshot||(baseRecord&&baseRecord.snapshot)") && cloudSource.includes("if(!baseSnapshot)"), "Pending sync must merge against its captured baseline and preserve older data when no baseline exists");
const mergeStart = html.indexOf("function mergeCloudSnapshots(base,local,remote){");
const mergeEnd = html.indexOf("function cloudPayloadFromRemote(d){", mergeStart);
assert(mergeStart >= 0 && mergeEnd > mergeStart, "Online three-way merge function is missing");
const mergeOnline = vm.runInNewContext(html.slice(mergeStart, mergeEnd) + "; mergeCloudSnapshots", { JSON, Date });
const mergeBase = { members:[{id:1,name:"Base",updatedAt:"2026-01-01T00:00:00Z"}], deposits:[], expenses:[], meals:[], history:[], nextId:2, month:"2026-01", preparerName:"", settings:{} };
const mergeLocal = Object.assign({}, mergeBase, { members:[], deposits:[{id:2,amount:10,ownerUserId:"local"}] });
const mergeRemote = Object.assign({}, mergeBase, { members:[{id:1,name:"Remote edit",updatedAt:"2026-01-03T00:00:00Z"}], expenses:[{id:3,amount:20,ownerUserId:"remote"}] });
const onlineMerged = mergeOnline(mergeBase, mergeLocal, mergeRemote);
assert(!onlineMerged.members.some(x => x.id === 1), "Online delete-versus-edit conflict must preserve the explicit deletion");
assert(onlineMerged.history.some(x => x.action === "__SYNC_TOMBSTONE__" && x.type === "members" && String(x.recordId) === "1"), "Online deletion must create a durable hidden tombstone");
assert(onlineMerged.deposits.some(x => x.id === 2) && onlineMerged.expenses.some(x => x.id === 3), "Online merge must preserve independent additions from both devices");
console.log("✓ Online/offline delete conflict and independent-change merge regression tests");
assert(cloudSource.includes('tombstoneAction="__SYNC_TOMBSTONE__"') && cloudSource.includes("A deletion on either device wins over a concurrent edit"), "Delete-versus-edit conflicts must create durable record tombstones");
assert(html.includes('return x.action !== "__SYNC_TOMBSTONE__"') && html.includes('return x.action === "__SYNC_TOMBSTONE__"'), "Internal sync tombstones must stay hidden and survive clearing visible history");
assert(cloudSource.includes("async function flushPendingState(currentState)") && cloudSource.includes("item.state=JSON.parse(JSON.stringify(currentState))"), "Reconnect must flush the latest local snapshot, not an older queued copy");
assert(cloudSource.includes("await writePending(key,item);") && cloudSource.includes("Persist the freshest local state before attempting network writes"), "Pending sync must persist the latest local edits before every retry");
assert(html.includes("flushPendingState(cloudPayload())"), "Login and reconnect must pass the latest persisted state to pending sync");
assert(html.includes("flushPendingState(localOwner===userId?cloudPayload():null)"), "Pending sync must not substitute another account's local state into the current account queue");
assert(cloudSource.includes('conflict.code="SYNC_CONFLICT";throw conflict;'), "Revision conflicts must be surfaced to the caller");
assert(cloudSource.includes('if(!item.state||!Array.isArray(item.state.members)||!Array.isArray(item.state.meals))throw new Error("অপেক্ষমাণ ডেটার কাঠামো সঠিক নয়")'), "Malformed pending snapshots must not be uploaded");
assert(cloudSource.includes("expected=revision;") && cloudSource.includes("p_expected_revision:expected"), "Cloud writes must use optimistic revision matching");
assert(cloudSource.includes("let pushQueue=Promise.resolve();"), "Concurrent cloud writes must be serialized per client");
assert(cloudSource.includes("const requestClient=requireClient(),snapshot=JSON.parse(JSON.stringify(state));") && cloudSource.includes("if(requestClient!==client)throw new Error"), "Queued snapshots must not be sent through a different account after an account switch");
assert(cloudSource.includes("snapshot=JSON.parse(JSON.stringify(state))"), "Queued cloud writes must capture immutable state snapshots");
assert(cloudSource.includes("const pending=pushQueue.then(run,run);") && cloudSource.includes("pushQueue=pending.then(()=>undefined,()=>undefined);"), "A failed write must not poison the serialized write queue");
assert(!cloudSource.includes("return pushState(state)"), "RPC fallback must not recursively enqueue and deadlock the write queue");
assert(html.includes("CLOUD_BASELINE_PREFIX") && html.includes("writeCloudBaseline(userId,remoteRevision,snapshot)"), "Last synced state and revision must persist across app refreshes");
assert(html.includes("function cloudSnapshotHash(snapshot)") && html.includes("hash:cloudSnapshotHash(snapshot)") && html.includes("snapshot:snapshot"), "Persist the baseline fingerprint and snapshot required for safe three-way merge");
assert(html.includes("localOwner===userId&&baseline&&cloudSnapshotHash(localSnapshot)!==baseline.hash"), "Login must detect local changes left unsynced before a refresh");
assert(html.includes("function cloudPayloadFromRemote(d)") && html.includes("cloudSnapshotHash(localSnapshot)===cloudSnapshotHash(remoteSnapshot)"), "Login must recognize a write committed before its acknowledgement was interrupted");
assert(html.includes("await syncLocalChangesNow();var remote=await window.MessCloud.pullState()"), "Manual refresh must upload local changes before pulling server state");
assert(html.includes("if(JSON.stringify(cloudPayload())!==lastCloudSnapshot)"), "Realtime must not overwrite unsynced local changes");
assert(html.includes("cloudSyncInFlight>0"), "Realtime must ignore notifications while a local write is in flight");
const profileSyncStart = html.indexOf("function syncCloudProfilesToMembers(profiles)");
const profileSyncEnd = html.indexOf("var cloudPermissionTarget", profileSyncStart);
const profileSyncBlock = html.slice(profileSyncStart, profileSyncEnd);
assert(profileSyncStart >= 0 && profileSyncEnd > profileSyncStart && !profileSyncBlock.includes("S.members.push("), "Refreshing account profiles must never recreate an Admin-deleted mess member");
assert(profileSyncBlock.includes("S.members.find(function(x){return x.cloudUserId===p.user_id;})"), "Only explicitly linked accounts may update an existing mess member");
assert(!profileSyncBlock.includes("String(p.phone)") && !profileSyncBlock.includes("!x.cloudUserId"), "Signup profiles must never auto-link to a mess member by phone number");
assert(cloudSource.includes('rpc("mess_get_permitted_state")'), "Cloud reads must use the filtered server-side RPC");
assert(cloudSource.includes('rpc("mess_push_permitted_state"'), "Cloud writes must use the permission-aware server-side RPC");
assert(cloudSource.includes('table:"mess_state_events"'), "Realtime must subscribe only to revision metadata, not raw state");
assert(cloudSource.includes("permissionRpcAvailable===false"), "Client must remain compatible while the server migration is pending");
console.log("✓ Account-switching isolation and offline conflict regression invariants");

const scriptTags = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)];
const openingCount = (html.match(/<script\b/gi) || []).length;
const closingCount = (html.match(/<\/script\s*>/gi) || []).length;
assert(openingCount === closingCount, "HTML script tags are unbalanced");
for (const [, attrs, body] of scriptTags) {
  if (/\bsrc\s*=/.test(attrs) || !body.trim()) continue;
  try {
    new vm.Script(body, { filename: "www/index.html:inline-script" });
  } catch (error) {
    throw new Error("Inline script syntax error: " + error.message);
  }
}
console.log("✓ HTML script tags and inline JavaScript syntax");

for (const match of html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi)) {
  const src = match[1];
  if (/^(https?:)?\/\//i.test(src) || src.startsWith("data:")) continue;
  const local = path.resolve(root, "www", src);
  assert(local.startsWith(path.resolve(root, "www") + path.sep), "Script path escapes www/: " + src);
  assert(fs.existsSync(local), "Missing local script asset: " + src);
}
console.log("✓ All local script assets exist");

for (const file of ["src/cloud-sync.js", "src/native-share.js", "www/service-worker.js"]) {
  const result = spawnSync(process.execPath, ["--check", file], { cwd: root, encoding: "utf8" });
  assert(result.status === 0, file + " syntax check failed: " + (result.stderr || result.stdout));
}
console.log("✓ JavaScript source syntax checks");

const backupValidatorMatch = html.match(/function validateBackupPayload\(payload\) \{[\s\S]*?\n      \}/);
assert(backupValidatorMatch, "Backup restore must use the shared payload validator");
const validateBackupPayload = vm.runInNewContext(backupValidatorMatch[0] + "; validateBackupPayload", { Number, Array, Object, Error });
const validBackup = { app:"Mess Manager", version:1, state:{
  members:[{id:1,name:"রহিম"}], deposits:[{amount:100,date:"2026-12-01"}],
  expenses:[{amount:50,date:"2026-12-02"}], meals:[{count:2,date:"2026-12-03"}],
  history:[], settings:{theme:"system"}, nextId:2, preparerName:"করিম"
}};
assert(validateBackupPayload(validBackup) === validBackup.state, "Valid backup must be accepted");
assert(validateBackupPayload(Object.assign({}, validBackup, { version:2 })) === validBackup.state, "Pre-restore safety snapshot version 2 must remain accepted");
const invalidBackups = [
  [Object.assign({}, validBackup, { app:"Unknown App" }), "wrong app"],
  [Object.assign({}, validBackup, { version:99 }), "unsupported backup version"],
  [Object.assign({}, validBackup, { exportedAt:"not-a-date" }), "invalid export timestamp"],
  [{ app:"Mess Manager", state:{} }, "missing required arrays"],
  [{ app:"Mess Manager", version:1, state:Object.assign({}, validBackup.state, { members:[{id:1,name:"A"},{id:1,name:"B"}] }) }, "duplicate member IDs"],
  [{ app:"Mess Manager", version:1, state:Object.assign({}, validBackup.state, { deposits:[{id:1,amount:10,date:"2026-12-01"},{id:"1",amount:20,date:"2026-12-02"}] }) }, "duplicate deposit IDs"],
  [{ app:"Mess Manager", version:1, state:Object.assign({}, validBackup.state, { meals:[{id:1.5,count:2,date:"2026-12-01"}] }) }, "fractional meal ID"],
  [{ app:"Mess Manager", state:Object.assign({}, validBackup.state, { deposits:[{amount:"",date:"2026-12-01"}] }) }, "empty amount"],
  [{ app:"Mess Manager", state:Object.assign({}, validBackup.state, { expenses:[{amount:10,date:""}] }) }, "empty date"],
  [{ app:"Mess Manager", state:Object.assign({}, validBackup.state, { meals:[{count:2,date:"2026-02-31"}] }) }, "impossible calendar date"],
  [{ app:"Mess Manager", state:Object.assign({}, validBackup.state, { members:[{id:1,name:7}] }) }, "invalid member name"],
  [{ app:"Mess Manager", state:Object.assign({}, validBackup.state, { meals:[{count:"many",date:"2026-12-01"}] }) }, "invalid meal count"],
  [{ app:"Mess Manager", state:Object.assign({}, validBackup.state, { history:{} }) }, "invalid history"],
  [{ app:"Mess Manager", state:Object.assign({}, validBackup.state, { settings:[] }) }, "invalid settings"],
  [{ app:"Mess Manager", state:Object.assign({}, validBackup.state, { nextId:0 }) }, "invalid next ID"],
  [{ app:"Mess Manager", state:Object.assign({}, validBackup.state, { nextId:1.5 }) }, "fractional next ID"]
];
for (const [payload, label] of invalidBackups) {
  let rejected = false;
  try { validateBackupPayload(payload); } catch (_) { rejected = true; }
  assert(rejected, "Backup validator must reject " + label);
}
console.log("✓ Backup/restore payload validation regression tests (" + (invalidBackups.length + 1) + " cases)");
assert(html.includes("function backupRestorePreviewText(d, payload, sourceLabel)"), "Restore must present a dry-run summary before replacing data");
assert(html.includes('backupRestorePreviewText(d, payload, "ব্যাকআপ")') && html.includes('backupRestorePreviewText(d, payload, "নিরাপত্তা কপি")'), "Both imported backups and safety snapshots must use the same preview");
assert(html.includes("বর্তমান → ব্যাকআপ") && html.includes("depositTotal") && html.includes("expenseTotal"), "Restore preview must compare current and incoming record counts and financial totals");
assert(html.includes("ব্যাকআপের মেসের নাম বর্তমান মেসের নামের সঙ্গে মিলছে না"), "Restore preview must warn when the displayed mess names differ");

assert(html.includes('id="global-sync-indicator"') && html.includes('id="global-sync-primary"'), "Signed-in users must see a global sync status indicator");
assert(html.includes("async function refreshGlobalSyncIndicator()") && html.includes('window.MessCloud.getPendingSyncInfo()'), "Global sync status must show the current user's pending snapshot state");
assert(html.includes('window.addEventListener("offline",refreshGlobalSyncIndicator)') && html.includes('window.addEventListener("online",function(){if(!cloudOfflineMode)scheduleCloudSync();refreshGlobalSyncIndicator();})'), "Global sync indicator must update when connectivity changes");
assert(html.includes("সর্বশেষ Sync:") && html.includes("১টি পরিবর্তনের Snapshot অপেক্ষমাণ"), "Global sync indicator must show last successful sync and pending snapshot state");



assert(sw.includes("if (url.origin !== APP_ORIGIN) return;"), "Service worker must bypass third-party requests");
assert(sw.includes("if (!isAppNavigation && !isKnownStaticAsset) return;"), "Service worker must bypass dynamic same-origin requests");
assert(!/caches\.put\(request,\s*response\.clone\(\)\)/.test(sw) || sw.includes("isKnownStaticAsset"), "Unexpected broad cache write");
console.log("✓ Service worker cache boundaries");

assert(pkg.scripts && pkg.scripts["build:plugins"], "Missing build:plugins script");
assert(pkg.scripts["build:android"], "Missing build:android script");
console.log("✓ Package build scripts present");
console.log("All static project checks passed.");
