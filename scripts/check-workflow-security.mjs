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
if (/\b(?:assembleDebug|assembleRelease|bundleRelease|gradlew\s+assemble|gradlew\s+bundle)\b/.test(android)) {
  throw new Error('Android workflow must not compile or package a mobile artifact in this validation-only task.');
}
if (/pull_request_target|secrets\./.test(android)) {
  throw new Error('Android workflow contains a privileged trigger or secret reference.');
}
if (!/^\s*if:\s*false\s*$/m.test(android)) {
  throw new Error('Android artifact upload must remain explicitly disabled.');
}

const validate = fs.readFileSync(path.join(workflowDir, 'validate.yml'), 'utf8');
if (/\b(contents|packages|actions|checks|pull-requests):\s*write\b/.test(validate)) {
  throw new Error('Validation workflow must remain read-only.');
}
const deploy = fs.readFileSync(path.join(workflowDir, 'deploy-pages.yml'), 'utf8');
if (!deploy.includes('uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7')
  || !deploy.includes('          node-version: 24')
  || !deploy.includes('run: npm ci')
  || !deploy.includes('run: npm run build:plugins')
  || !deploy.includes('run: npm audit --omit=dev --audit-level=low')
  || !deploy.includes('run: npm audit --audit-level=low')) {
  throw new Error('Pages deployment must install the locked Node 24 toolchain, audit dependencies, and build browser plugins before uploading.');
}
if (!deploy.includes('uses: actions/upload-pages-artifact@7b1f4a764d45c48632c6b24a0339c27f5614fb0b # v4.0.0')
  || !deploy.includes('          path: ./www')
  || !deploy.includes('          retention-days: 1')) {
  throw new Error('Pages workflow must upload ./www with the pinned upload-pages-artifact action and short retention.');
}
if (deploy.includes('actions/upload-artifact@') || deploy.includes('Archive web app for Pages')
  || !deploy.includes('name: github-pages-${{ github.run_id }}-${{ github.run_attempt }}')
  || !deploy.includes('artifact_name: github-pages-${{ github.run_id }}-${{ github.run_attempt }}')) {
  throw new Error('Pages workflow must use the pinned Pages artifact with a run-attempt-scoped name; generic artifact uploads are forbidden.');
}
if (!/^  deploy:\n    permissions:\n      contents: read\n      pages: write\n      id-token: write/m.test(deploy)) {
  throw new Error('Pages write and OIDC permissions must be limited to the deploy job.');
}
const topLevelPermissions = deploy.match(/^permissions:\n((?:  [^\n]*\n)+)/m)?.[1] || '';
if (topLevelPermissions.includes('write')) {
  throw new Error('Pages write/OIDC permissions must not be workflow-wide.');
}

console.log(`Workflow supply-chain policy passed: ${files.length} workflows, ${pinnedActions} immutable action pins, job-level least-privilege permissions, no pull_request_target, and no APK build on pull_request.`);
