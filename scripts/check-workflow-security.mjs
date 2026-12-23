import fs from 'node:fs';
import path from 'node:path';

const workflowDir = '.github/workflows';
const files = fs.readdirSync(workflowDir).filter((name) => /\.ya?ml$/i.test(name));
if (files.length === 0) throw new Error('No workflow files found.');

let pinnedActions = 0;
for (const file of files) {
  const source = fs.readFileSync(path.join(workflowDir, file), 'utf8');
  if (/^\s*pull_request_target\s*:/m.test(source)) {
    throw new Error(`${file}: pull_request_target is not allowed without a reviewed isolation design.`);
  }
  if (!/^permissions:\s*$/m.test(source)) {
    throw new Error(`${file}: explicit workflow-level permissions are required.`);
  }
  if (!/^    permissions:\n      contents: read/m.test(source)) {
    throw new Error(`${file}: every job must declare its own permissions.`);
  }

  const actionLines = source.split(/\r?\n/).filter((line) => /^\s*uses:\s*/.test(line));
  const checkoutLines = actionLines.filter((line) => /uses:\s*actions\/checkout@/.test(line));
  const credentialOptOuts = (source.match(/^\s+persist-credentials:\s*false\s*$/gm) || []).length;
  if (credentialOptOuts !== checkoutLines.length) {
    throw new Error(`${file}: every checkout must set persist-credentials: false.`);
  }

  for (const line of actionLines) {
    const match = line.match(/^\s*uses:\s*([^\s#]+)\s*(?:#\s*(v\d+(?:\.\d+\.\d+)?))?\s*$/);
    if (!match) throw new Error(`${file}: unable to parse action reference: ${line.trim()}`);
    const reference = match[1];
    const at = reference.lastIndexOf('@');
    if (at < 0 || !/^[a-f0-9]{40}$/i.test(reference.slice(at + 1))) {
      throw new Error(`${file}: action must be pinned to a full 40-character commit SHA: ${reference}`);
    }
    if (!match[2]) throw new Error(`${file}: pinned action requires a version comment: ${reference}`);
    pinnedActions += 1;
  }
}

const android = fs.readFileSync(path.join(workflowDir, 'android-apk.yml'), 'utf8');
if (!/^\s*if:\s*github\.event_name\s*!=\s*'pull_request'\s*$/m.test(android)) {
  throw new Error('Android packaging must not run for untrusted pull_request events.');
}
if (/pull_request_target|secrets\./.test(android)) {
  throw new Error('Android PR workflow contains a privileged trigger or secret reference.');
}

const validate = fs.readFileSync(path.join(workflowDir, 'validate.yml'), 'utf8');
const lockfileWriterCondition = "    if: github.event_name == 'push' && github.ref == 'refs/heads/deps/capacitor-v9-grouped-lockfile'";
const lockfileWriterPermissions = "    permissions:\n      actions: read\n      contents: write";
const writePermissionLines = validate.split(/\r?\n/).filter((line) => /: write$/.test(line));
if (writePermissionLines.length > 0) {
  if (!validate.includes("  commit-lockfile:\n")
    || !validate.includes(lockfileWriterCondition)
    || !validate.includes(lockfileWriterPermissions)
    || writePermissionLines.length !== 2
    || !writePermissionLines.includes("      actions: write") && writePermissionLines.includes("      actions: write")) {
    throw new Error('Only the exact branch-gated lockfile commit job may have actions:read and contents:write.');
  }
}
const deploy = fs.readFileSync(path.join(workflowDir, 'deploy-pages.yml'), 'utf8');
if (!/^  deploy:\n    permissions:\n      contents: read\n      pages: write\n      id-token: write/m.test(deploy)) {
  throw new Error('Pages write and OIDC permissions must be limited to the deploy job.');
}
const topLevelPermissions = deploy.match(/^permissions:\n((?:  [^\n]*\n)+)/m)?.[1] || '';
if (topLevelPermissions.includes('write')) {
  throw new Error('Pages write/OIDC permissions must not be workflow-wide.');
}

console.log(`Workflow supply-chain policy passed: ${files.length} workflows, ${pinnedActions} immutable action pins, job-level least-privilege permissions, no pull_request_target, and no APK build on pull_request.`);
