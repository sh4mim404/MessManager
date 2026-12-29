import fs from "node:fs";
import assert from "node:assert/strict";

const read = (p) => fs.readFileSync(new URL("../" + p, import.meta.url), "utf8");
const design = read("docs/MULTI_MESS_ARCHITECTURE_BN.md");
const sql = read("supabase/proposals/20261229_multi_mess_expand.proposal.sql");
const rollback = read("supabase/proposals/20261229_multi_mess_rollback.proposal.sql");

// The model is deliberately tiny and deterministic: it verifies the tenant
// contract, not PostgreSQL's RLS engine. Real pgTAP tests remain a release gate.
const memberships = [
  { messId:"A", userId:"u1", role:"admin", status:"active", permissions:{} },
  { messId:"A", userId:"u2", role:"user", status:"active", permissions:{ meals_add:true, deposits_view:true } },
  { messId:"B", userId:"u1", role:"user", status:"active", permissions:{ expenses_view:true } },
  { messId:"B", userId:"u2", role:"admin", status:"active", permissions:{} },
  { messId:"B", userId:"u3", role:"user", status:"pending", permissions:{ meals_add:true } }
];
const membership = (userId,messId) => memberships.find(m=>m.userId===userId&&m.messId===messId);
const isMember = (userId,messId) => membership(userId,messId)?.status==="active";
const isAdmin = (userId,messId) => isMember(userId,messId)&&membership(userId,messId).role==="admin";
const hasPermission = (userId,messId,key) => isAdmin(userId,messId) || (isMember(userId,messId)&&membership(userId,messId).permissions[key]===true);
const canWrite = (userId,messId,key,ownerUserId) => isMember(userId,messId)&&
  (isAdmin(userId,messId)||(hasPermission(userId,messId,key)&&ownerUserId===userId));

assert.equal(isMember("u1","A"),true);
assert.equal(isAdmin("u1","A"),true);
assert.equal(isAdmin("u1","B"),false,"Admin role in A must not grant Admin in B");
assert.equal(isMember("u3","B"),false,"Pending membership must not authorize reads");
assert.equal(isMember("u1","C"),false,"Unknown tenant must be denied");
assert.equal(hasPermission("u2","A","meals_add"),true);
assert.equal(hasPermission("u2","A","meals_delete"),false,"Missing permission must be default-deny");
assert.equal(hasPermission("u1","B","meals_add"),false,"Permissions must not bleed between tenants");
assert.equal(canWrite("u2","A","meals_add","u2"),true);
assert.equal(canWrite("u2","A","meals_add","u1"),false,"User cannot edit another owner's record");
assert.equal(canWrite("u1","B","meals_add","u1"),false,"A tenant permission cannot authorize another tenant");
assert.equal(canWrite("u1","B","expenses_edit","u1"),false,"Admin in A cannot write B without B membership");

// Last active Admin protection is scoped to the tenant, not global.
function mayRemoveAdmin(rows,messId,userId){
  const target=rows.find(x=>x.messId===messId&&x.userId===userId);
  if(!target||target.role!=="admin"||target.status!=="active")return true;
  return rows.filter(x=>x.messId===messId&&x.role==="admin"&&x.status==="active"&&x.userId!==userId).length>0;
}
assert.equal(mayRemoveAdmin(memberships,"A","u1"),false);
assert.equal(mayRemoveAdmin(memberships,"B","u2"),false);
assert.equal(mayRemoveAdmin([...memberships,{messId:"A",userId:"u4",role:"admin",status:"active"}],"A","u1"),true);

// Audit log is immutable; backup restore is scoped and Admin-only.
function mutateAudit(){throw new Error("append-only");}
assert.throws(mutateAudit,/append-only/);
const canRestore=(userId,messId)=>isAdmin(userId,messId);
assert.equal(canRestore("u1","A"),true);
assert.equal(canRestore("u1","B"),false);
assert.equal(canRestore("u2","A"),false);

// Offline queues are keyed by both account and tenant.
const queueKey=(userId,messId)=>`mess-manager-pending-sync-v2:${userId}:${messId}`;
assert.notEqual(queueKey("u1","A"),queueKey("u1","B"));
assert.notEqual(queueKey("u1","A"),queueKey("u2","A"));
assert.equal(queueKey("u1","A"),"mess-manager-pending-sync-v2:u1:A");

// SQL proposal must remain additive, tenant-scoped, and fail-closed.
for(const token of [
  "create table if not exists public.messes",
  "create table if not exists public.mess_memberships",
  "create table if not exists public.mess_tenant_state",
  "create table if not exists public.mess_tenant_audit_log",
  "alter table public.messes enable row level security",
  "alter table public.mess_memberships enable row level security",
  "alter table public.mess_tenant_state enable row level security",
  "alter table public.mess_tenant_audit_log enable row level security",
  "auth.uid() is not null",
  "set search_path=''",
  "private.is_mess_member(mess_id)",
  "private.is_mess_admin(mess_id)",
  "with check (private.is_mess_admin(mess_id))",
  "before update or delete",
  "single-mess-state-1",
  "select v_mess_id,data,revision from public.mess_state where id=1"
]) assert.ok(sql.includes(token),`SQL proposal missing required safety invariant: ${token}`);
assert.doesNotMatch(sql,/\b(drop table|delete\s+from\s+public\.mess_state|update\s+public\.mess_state)\b/i,
  "Proposal must never delete or rewrite the legacy production source");
assert.match(sql,/tenant_state_update_admin[\s\S]*?using \(private\.is_mess_admin\(mess_id\)\)[\s\S]*?with check \(private\.is_mess_admin\(mess_id\)\)/,
  "Until tenant-aware write enforcement is implemented, tenant state updates must remain Admin-only");
assert.match(design,/feature flag defaulting to \*\*false\*\*/);
assert.match(design,/do not drop tenant tables or attempt destructive reverse migration/i);
assert.match(design,/never overwrite server state/i);
for(const token of [
  "Rollback refused: another tenant exists",
  "Rollback refused: tenant audit activity exists",
  "Rollback refused: tenant state no longer exactly matches the legacy source",
  "Rollback refused: tenant membership roles, status or permissions changed",
  "drop table public.messes"
]) assert.ok(rollback.includes(token),`Rollback proposal missing guard: ${token}`);
assert.doesNotMatch(rollback,/\b(drop\s+table\s+public\.mess_state|delete\s+from\s+public\.mess_state|update\s+public\.mess_state)\b/i,
  "Rollback must never drop or rewrite legacy production tables");
assert.ok(rollback.indexOf("drop table public.messes") < rollback.indexOf("drop function if exists private.is_mess_member"),
  "Rollback must remove tenant policies before dropping their helper functions");

console.log("✓ Multi-Mess design contract: tenant isolation, per-mess roles/permissions, ownership, last Admin, audit immutability, backup scope, offline queue isolation, additive SQL and rollback guards");
console.log("NOTE: This is a deterministic design-contract test, not a PostgreSQL RLS or migration integration test.");
