import fs from 'node:fs';
import path from 'node:path';

const workflowDir = '.github/workflows';
const files = fs.readdirSync(workflowDir).filter((name) => /\.ya?ml$/i.test(name));
if (files.length === 0) throw new Error('No workflow files found.');

let pinnedActions = 0;
for (const file of files) {
  const fullPath = path.join(workflowDir, file);
  const source = fs.readFileSync(fullPath, 'utf8');
  if (/^\s*pull_request_target\s*:/m.test(source)) {
    throw new Error(`${file}: pull_request_target is not allowed without a reviewed isolation design.`);
  }
  if (!/^permissions:\s*$/m.test(source)) {
    throw new Error(`${file}: explicit workflow-level permissions are required.`);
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
    if (at < 0) throw new Error(`${file}: action reference has no immutable ref: ${reference}`);
    const sha = reference.slice(at + 1);
    if (!/^[a-f0-9]{40}$/i.test(sha)) {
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
if (/\b(contents|packages|actions|checks|pull-requests):\s*write\b/.test(validate)) {
  throw new Error('Validation workflow must remain read-only.');
}
const deploy = fs.readFileSync(path.join(workflowDir, 'deploy-pages.yml'), 'utf8');
if (!/^  deploy:\n    permissions:\n      contents: read\n      pages: write\n      id-token: write/m.test(deploy)) {
  throw new Error('Pages write and OIDC permissions must be limited to the deploy job.');
}
if (/^permissions:[\s\S]*?^  (?:pages|id-token):\s*write/m.test(deploy)) {
  throw new Error('Pages write/OIDC permissions must not be workflow-wide.');
}

console.log(`Workflow supply-chain policy passed: ${files.length} workflows, ${pinnedActions} immutable action pins, explicit least-privilege permissions, no pull_request_target, and no APK build on pull_request.`);
