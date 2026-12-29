      "use strict";
/*
 * Multi-Mess application gate.
 * Deliberately hard-disabled in this proposal branch. There is no URL,
 * localStorage, profile, or server-side switch that can enable it.
 */
var MULTI_MESS_FEATURE_ENABLED = false;
var MULTI_MESS_DISABLED_MESSAGE = "Multi-Mess এখনো সক্রিয় নয়। Single-Mess-ই বর্তমান ব্যবহারের জন্য নির্ধারিত।";

function multiMessAssertEnabled() {
  if (MULTI_MESS_FEATURE_ENABLED !== true) {
    throw new Error(MULTI_MESS_DISABLED_MESSAGE);
  }
  if (!window.MessCloud) throw new Error("Cloud client is not ready");
}

window.MessMultiMess = Object.freeze({
  isEnabled: function () {
    return MULTI_MESS_FEATURE_ENABLED === true;
  },
  assertEnabled: multiMessAssertEnabled,
  listMemberships: async function () {
    multiMessAssertEnabled();
    return window.MessCloud.listMyMessMemberships();
  },
  getTenantState: async function (messId) {
    multiMessAssertEnabled();
    return window.MessCloud.getTenantState(messId);
  },
  pushTenantState: async function (messId, data, revision) {
    multiMessAssertEnabled();
    return window.MessCloud.pushTenantState(messId, data, revision);
  },
  createTenant: async function (name) {
    multiMessAssertEnabled();
    return window.MessCloud.createTenant(name);
  },
  inviteMember: async function (messId, email, role, permissions) {
    multiMessAssertEnabled();
    return window.MessCloud.inviteTenantMember(messId, email, role, permissions);
  },
  acceptInvite: async function (token) {
    multiMessAssertEnabled();
    return window.MessCloud.acceptTenantInvite(token);
  },
  revokeMembership: async function (messId, userId) {
    multiMessAssertEnabled();
    return window.MessCloud.revokeTenantMembership(messId, userId);
  },
  exportBackup: async function (messId) {
    multiMessAssertEnabled();
    return window.MessCloud.exportTenantBackup(messId);
  },
  restoreBackup: async function (messId, backup, expectedRevision) {
    multiMessAssertEnabled();
    return window.MessCloud.restoreTenantBackup(messId, backup, expectedRevision);
  },
  enqueueOperation: async function (messId, operationId, baseRevision, payload) {
    multiMessAssertEnabled();
    return window.MessCloud.enqueueTenantOperation(messId, operationId, baseRevision, payload);
  },
  reconcileQueue: async function (messId) {
    multiMessAssertEnabled();
    return window.MessCloud.reconcileTenantQueue(messId);
  }
});
