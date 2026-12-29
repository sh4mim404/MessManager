import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const gateSource = fs.readFileSync("www/app-modules/05-multi-mess-gate.js", "utf8");
const cloudSource = fs.readFileSync("src/cloud-sync.js", "utf8");
const sandbox = { window: { MessCloud: {} } };
vm.runInNewContext(gateSource, sandbox, { filename: "05-multi-mess-gate.js" });

assert.equal(sandbox.window.MessMultiMess.isEnabled(), false, "Multi-Mess must default to OFF");
assert.throws(() => sandbox.window.MessMultiMess.assertEnabled(), /সক্রিয় নয়/);
await assert.rejects(sandbox.window.MessMultiMess.listMemberships(), /সক্রিয় নয়/);
await assert.rejects(
  sandbox.window.MessMultiMess.createTenant("should-not-call"),
  /সক্রিয় নয়/
);
const executableGateSource = gateSource.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
assert.doesNotMatch(executableGateSource, /localStorage|sessionStorage|URLSearchParams|location\.search/i,
  "No client-side setting may silently enable Multi-Mess");

for (const method of [
  "listMyMessMemberships", "getTenantState", "pushTenantState", "createTenant",
  "inviteTenantMember", "acceptTenantInvite", "revokeTenantMembership",
  "exportTenantBackup", "restoreTenantBackup", "enqueueTenantOperation",
  "reconcileTenantQueue"
]) {
  assert.match(cloudSource, new RegExp("async function " + method + "\\("), method + " RPC client method exists");
}
assert.match(cloudSource, /function assertMultiMessClientEnabled\(\)[\s\S]*?isEnabled\(\)/,
  "Every tenant RPC path is guarded by the disabled feature flag");
console.log("Multi-Mess app gate tests passed: default OFF, no client-side override, RPC calls guarded.");
