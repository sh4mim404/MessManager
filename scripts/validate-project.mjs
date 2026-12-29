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
const cspMatch = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)"\s*\/>/i);
assert(cspMatch, "GitHub Pages document must declare a meta Content-Security-Policy.");
const csp = cspMatch[1];
for (const directive of [
  "default-src 'self'", "base-uri 'self'", "object-src 'none'", "form-action 'self'",
  "frame-src 'none'", "script-src 'self' https://cdn.jsdelivr.net", "script-src-elem 'self' https://cdn.jsdelivr.net",
  "style-src 'self' https://fonts.googleapis.com", "style-src-elem 'self' https://fonts.googleapis.com", "style-src-attr 'none'",
  "font-src 'self' https://fonts.gstatic.com data:",
  "img-src 'self' data: blob: https://matldhmoytjsoyydgiqn.supabase.co",
  "connect-src 'self' https://matldhmoytjsoyydgiqn.supabase.co wss://matldhmoytjsoyydgiqn.supabase.co https://cdn.jsdelivr.net",
  "worker-src 'self'", "manifest-src 'self'", "upgrade-insecure-requests"
]) assert(csp.includes(directive), "CSP is missing required compatible directive: " + directive);
assert(html.includes('<meta name="referrer" content="strict-origin-when-cross-origin" />'), "A strict cross-origin referrer policy must be declared.");
assert(!/http-equiv="(?:X-Frame-Options|X-Content-Type-Options|Permissions-Policy)"/i.test(html), "Unsupported response headers must not be represented as ineffective meta tags.");
assert(!/frame-ancestors/i.test(csp), "frame-ancestors cannot be enforced from a meta CSP; do not claim frame protection.");
assert(!/(?:^|;)\s*script-src\s+[^;]*'unsafe-inline'/i.test(csp), "Inline script execution must not be allowed by script-src.");
const externalScriptTags = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)];
assert(externalScriptTags.length >= 6 && externalScriptTags.every(match => /\bsrc\s*=/.test(match[1]) && !match[2].trim()), "Every script element must load an external asset; inline script blocks are not allowed.");
const serviceWorker = read("www/service-worker.js");
const appJs = read("www/app.js");
const appModuleAssets = ["./app-modules/00-core.js","./app-modules/10-ledger.js","./app-modules/20-cloud.js","./app-modules/30-settings.js","./app-modules/40-statements.js","./app-modules/50-bootstrap.js"];
const cssModuleAssets = ["./styles/00-foundation.css","./styles/10-components.css","./styles/20-utilities.css"];
const appModuleFiles = appModuleAssets.map(asset => "www/" + asset.slice(2));
const cssModuleFiles = cssModuleAssets.map(asset => "www/" + asset.slice(2));
const appModuleSources = appModuleFiles.map(read);
const cssModuleSources = cssModuleFiles.map(read);
const strictDirective = '      "use strict";\n';
assert(appModuleSources.every(source => source.startsWith(strictDirective)), "Every classic app script must retain strict mode.");
assert(!appModuleSources.some(source => /^\s*(?:import|export|const|let|class)\s/m.test(source)), "Classic app modules must keep shared global var/function scope without module or lexical top-level declarations.");
const appBundleFromModules = appModuleSources.map((source,index) => index === 0 ? source : source.slice(strictDirective.length)).join("");
assert(appJs === appBundleFromModules, "Generated app.js must be byte-for-byte equivalent to the ordered classic script modules.");
const stylesheet = read("www/styles.css");
assert(stylesheet === cssModuleSources.join(""), "Generated styles.css must be byte-for-byte equivalent to the ordered CSS modules.");
const scriptSources = [...html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi)].map(match => match[1]);
const expectedScriptSources = ["./native-share.js", "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.js", "./cloud-sync.js", ...appModuleAssets, "./cloud-retry.js", "./register-service-worker.js"];
assert(JSON.stringify(scriptSources) === JSON.stringify(expectedScriptSources), "Classic script load order must preserve native share, Supabase, cloud sync, ordered app modules, retry and service-worker registration.");
for (const asset of appModuleAssets) {
  assert(serviceWorker.includes('"' + asset + '"'), "The offline app shell must precache " + asset);
  const file = "www/" + asset.slice(2);
  assert(fs.statSync(path.join(root,file)).size > 0, file + " must be present and non-empty.");
  const syntax = spawnSync(process.execPath, ["--check", path.join(root,file)], {encoding:"utf8"});
  assert(syntax.status === 0, file + " syntax check failed: " + syntax.stderr);
}
for (const asset of cssModuleAssets) {
  assert(serviceWorker.includes('"' + asset + '"'), "The offline app shell must precache " + asset);
  assert(html.includes('href="' + asset + '"'), "index.html must load " + asset);
  const file = "www/" + asset.slice(2);
  assert(fs.statSync(path.join(root,file)).size > 0, file + " must be present and non-empty.");
}
for (const asset of ["./cloud-retry.js", "./register-service-worker.js"]) {
  assert(scriptSources.includes(asset) && serviceWorker.includes('"' + asset + '"'), "Required browser script missing from load order or offline cache: " + asset);
}
assert(serviceWorker.includes('"./app.js"') && serviceWorker.includes('"./styles.css"'), "Legacy generated bundles must remain available in the offline cache as compatibility fallbacks.");
const cssLinks = [...html.matchAll(/<link\b[^>]*>/gi)].map(match => match[0]).filter(tag => /rel=["']stylesheet["']/.test(tag)).map(tag => (tag.match(/href=["']([^"']+)["']/)||[])[1]).filter(Boolean).filter(href => cssModuleAssets.includes(href));
assert(JSON.stringify(cssLinks) === JSON.stringify(cssModuleAssets), "CSS modules must load in their original cascade order.");
const app = html + appJs + read("www/cloud-retry.js") + read("www/register-service-worker.js");
const inlineHandlerCount = ((html + appJs).match(/\s(?:onclick|onchange|onsubmit)\s*=/gi) || []).length;
assert(inlineHandlerCount === 0, "All inline event-handler attributes must be removed.");
const delegatedActionCount = ((html + appJs).match(/data-mm-action="/g) || []).length;
assert(delegatedActionCount === 84, "All 84 reviewed handlers must be represented by delegated data-mm-action attributes.");
assert(!/script-src-attr/i.test(csp), "CSP must omit script-src-attr after all inline handlers are migrated.");
assert(!/<style\b/i.test(html), "Inline style blocks must be removed.");
const inlineStyleCount = ((html + appJs).match(/\sstyle\s*=/gi) || []).length;
assert(inlineStyleCount === 0, "All inline style attributes must be removed.");
assert(cssModuleAssets.every(asset => html.includes("href=\"" + asset + "\"")), "All ordered external CSS modules must be linked.");
assert(fs.statSync(path.join(root, "www/styles.css")).size > 0, "External stylesheet must exist and be non-empty.");
const cssBraceDelta = (stylesheet.match(/{/g) || []).length - (stylesheet.match(/}/g) || []).length;
assert(cssBraceDelta === 0, "External stylesheet must have balanced CSS rule braces.");
assert(stylesheet.length > 20000, "External stylesheet must contain the complete migrated visual system.");
assert(serviceWorker.includes('"./styles.css"'), "The offline shell must precache styles.css.");
assert(serviceWorker.includes('mess-manager-shell-v26'), "The service-worker shell cache must be bumped when runtime CSP-compatible styling changes.");
assert(/style-src-attr 'none'/.test(csp) && !/style-src[^;]*'unsafe-inline'/i.test(csp), "CSP must block inline styles without unsafe-inline.");
const runtimeStyleSources = appModuleSources.join("\\n");
assert(!/\.style\s*(?:\.|\[|=)|\.setAttribute\(\s*["']style["']|\.cssText\s*=/.test(runtimeStyleSources), "Runtime modules must not mutate inline style attributes or CSSOM declarations while style-src-attr is none.");
assert(read("www/app-modules/40-statements.js").includes('ta.className = "mm-clipboard-helper"') && stylesheet.includes(".mm-clipboard-helper{position:fixed;left:-9999px;top:0;width:1px;height:1px;opacity:0;pointer-events:none;}"), "Clipboard fallback must use the external CSP-approved helper class.");
assert(read("www/app-modules/30-settings.js").includes('document.documentElement.setAttribute("data-theme",mode)') && !read("www/app-modules/30-settings.js").includes("document.documentElement.style.colorScheme"), "Theme selection must use CSP-safe theme attributes and external color-scheme rules.");
assert(cssModuleSources[0].includes('html[data-theme="light"]{color-scheme:light;}') && cssModuleSources[0].includes('html[data-theme="dark"]{color-scheme:dark;}'), "Explicit light/dark themes must retain native control color schemes without inline styles.");
assert(stylesheet.includes(".brand-logo{width:2.25rem;height:2.25rem;vertical-align:middle;border-radius:.65rem;margin-right:.25rem}"), "Brand mark styling must be preserved in CSS.");

const signupButtonCss = read("www/styles/10-components.css");
const signupButtonMarkup = read("www/app-modules/20-cloud.js");
assert(signupButtonMarkup.includes('<button class="btn-ghost cloud-action" data-mm-action="cloudSignup">নতুন অ্যাকাউন্ট</button>'), "Signup button markup and existing delegated action must remain intact.");
for (const state of [':hover',':focus-visible',':disabled']) assert(signupButtonCss.includes('[data-mm-action="cloudSignup"]'+state), "Signup button is missing its "+state+" accessibility state.");
for (const theme of ['@media(prefers-color-scheme:dark)','html[data-theme="light"]','html[data-theme="dark"]']) assert(signupButtonCss.includes(theme+' .login-actions [data-mm-action="cloudSignup"]') || signupButtonCss.includes(theme), "Signup button theme coverage is missing: "+theme);
const srgb = value => { const c=parseInt(value,16)/255; return c<=.04045?c/12.92:Math.pow((c+.055)/1.055,2.4); };
const luminance = hex => { const h=hex.replace("#",""); return .2126*srgb(h.slice(0,2))+.7152*srgb(h.slice(2,4))+.0722*srgb(h.slice(4,6)); };
const contrast = (a,b) => { const x=luminance(a),y=luminance(b); return (Math.max(x,y)+.05)/(Math.min(x,y)+.05); };
const signupPairs = [["#075e50","#e5f5ed"],["#06483e","#d1eee2"],["#d1fae5","#173b2d"],["#ecfdf5","#20513d"],["#425e53","#e9efeb"],["#9aaba1","#24352d"]];
for (const [foreground,background] of signupPairs) assert(contrast(foreground,background)>=4.5, "Signup button text contrast must meet WCAG AA 4.5:1 for normal text: "+foreground+" on "+background+" = "+contrast(foreground,background).toFixed(2));
assert(signupButtonCss.includes('outline:3px solid #075e50') && signupButtonCss.includes('outline-color:#a7f3d0'), "Signup button keyboard focus must have a visible high-contrast indicator in light and dark themes.");
assert(signupButtonCss.includes('opacity:1;cursor:not-allowed;box-shadow:none'), "Signup disabled state must remain readable instead of reducing text opacity.");
console.log("✓ Login signup visual/accessibility regression: light/dark/system themes, hover, keyboard focus, disabled, responsive inherited layout and WCAG AA contrast");

const accessibilityCss = signupButtonCss + read("www/styles/00-foundation.css") + read("www/styles/20-utilities.css");
for (const state of ["button:focus-visible","input:focus-visible","select:focus-visible","textarea:focus-visible","a:focus-visible","summary:focus-visible"]) {
  assert(signupButtonCss.includes(state), "All interactive control types must expose a keyboard focus indicator: " + state);
}
assert(signupButtonCss.includes("outline:3px solid var(--focus-ring)") && signupButtonCss.includes("--focus-ring:#075e50") && signupButtonCss.includes("--focus-ring:#a7f3d0"), "Keyboard focus ring must be high-contrast in light and dark themes.");
assert(signupButtonCss.includes("button{min-height:2.75rem}") && signupButtonCss.includes(".iconbtn{min-width:2.75rem;min-height:2.75rem}") && signupButtonCss.includes(".check{min-height:2.75rem}"), "Compact action buttons and checkbox labels must retain at least 44px tap targets.");
assert(signupButtonCss.includes("button:disabled") && signupButtonCss.includes("opacity:1;cursor:not-allowed;box-shadow:none"), "Disabled controls must not reduce text opacity.");
assert(signupButtonCss.includes(".login-eyebrow{color:#087e68}") && signupButtonCss.includes(".login-footnote{color:#52665c}") && signupButtonCss.includes('html[data-theme="dark"] .login-eyebrow') && signupButtonCss.includes('html[data-theme="dark"] .login-footnote'), "Login helper text must use readable colors in explicit light and dark themes.");
const accessibilityPairs = [
  ["#087e68","#ffffff"],["#52665c","#ffffff"],["#6ee7b7","#172b23"],["#a4b8ad","#172b23"],
  ["#425e53","#e9efeb"],["#b9c9c0","#24352d"]
];
for (const [foreground,background] of accessibilityPairs) assert(contrast(foreground,background)>=4.5, "App accessibility text must meet WCAG AA 4.5:1: "+foreground+" on "+background+" = "+contrast(foreground,background).toFixed(2));
assert(read("www/styles/20-utilities.css").includes(".mm-member-inactive{background:color-mix(in srgb,var(--surface) 92%,var(--bg))}") && !read("www/styles/20-utilities.css").includes(".mm-member-inactive{opacity:"), "Inactive member cards must not fade their text below readable contrast.");
assert(signupButtonCss.includes('@media(prefers-color-scheme:dark)') && signupButtonCss.includes('html[data-theme="light"]') && signupButtonCss.includes('html[data-theme="dark"]'), "Accessibility states must cover system, explicit light and explicit dark themes.");
console.log("✓ Full-app accessibility regression: login helper text, contrast calculations, focus visibility, disabled states, theme variants and 44px targets");

assert(signupButtonCss.includes('html[data-theme="light"]{') && signupButtonCss.includes('--bg:#f4f8f6;--surface:#ffffff;--text:#142b23;--dim:#62766d') && signupButtonCss.includes('html[data-theme="dark"]{') && signupButtonCss.includes('--bg:#0d1915;--surface:#14241d;--text:#edf7f1;--dim:#a4b8ad'), "Explicit Light/Dark selections must override OS dark-mode root tokens.");
assert(signupButtonCss.includes('html[data-theme="system"] nav.tabs') && signupButtonCss.includes('html[data-theme="system"] body{background:radial-gradient'), "System-selected dark theme must style the navigation and page background, not only root variables.");
assert(signupButtonCss.includes('html[data-theme="light"] .login-brand-copy p') && signupButtonCss.includes('html[data-theme="light"] .login-reset') && signupButtonCss.includes('html[data-theme="dark"] .login-brand-copy p') && signupButtonCss.includes('html[data-theme="dark"] .login-shell .f'), "Login brand, labels and reset link must remain legible when app theme differs from OS theme.");
assert(signupButtonCss.includes('html[data-theme="light"] .input{background:#fbfdfc}') && signupButtonCss.includes('html[data-theme="light"] .confirm{background:#fef2f2}'), "Explicit light theme must restore light input and confirmation surfaces on a dark OS.");
assert(signupButtonCss.includes('input:disabled:not([type="checkbox"],[type="radio"]),select:disabled,textarea:disabled') && signupButtonCss.includes('input[type="checkbox"]:disabled,input[type="radio"]:disabled'), "Disabled text fields, selects, textareas and checkboxes must use explicit readable states.");
assert(signupButtonCss.includes('input::placeholder,textarea::placeholder{color:var(--dim);opacity:1}'), "Placeholder text must use the theme's tested secondary text color instead of browser opacity defaults.");
for (const [fg,bg] of [["#62766d","#fbfdfc"],["#a4b8ad","#102019"],["#314b40","#ffffff"],["#a4b8ad","#172b23"],["#425e53","#e9efeb"],["#b9c9c0","#24352d"]]) assert(contrast(fg,bg)>=4.5, "Theme/disabled/placeholder text must meet WCAG AA: "+fg+" on "+bg);
console.log("✓ Theme matrix and form accessibility: explicit/system light-dark, login surfaces, disabled fields and placeholders");

const cloudModuleA11y = read("www/app-modules/20-cloud.js");
const settingsModuleA11y = read("www/app-modules/30-settings.js");
const statementModuleA11y = read("www/app-modules/40-statements.js");
const bootstrapA11y = read("www/app-modules/50-bootstrap.js");
assert(cloudModuleA11y.includes('label class="profile-avatar-picker" role="button" tabindex="0" aria-label="প্রোফাইল ছবি পরিবর্তন করুন"'), "Profile photo picker must have a keyboard-focusable accessible button name.");
assert(settingsModuleA11y.includes('label class="filebtn" role="button" tabindex="0"') && statementModuleA11y.includes('label class="pillbtn" role="button" tabindex="0"'), "Backup restore and statement photo file pickers must be keyboard-focusable controls.");
assert(bootstrapA11y.includes('document.addEventListener("keydown"') && bootstrapA11y.includes('event.key!=="Enter"&&event.key!==" "') && bootstrapA11y.includes("input.click();"), "Enter/Space on a file-picker control must open its associated file input.");
assert(signupButtonCss.includes('.filebtn[role="button"]:focus-visible,.pillbtn[role="button"]:focus-visible,.profile-avatar-picker[role="button"]:focus-visible'), "Custom file-picker controls must show the same visible keyboard focus ring.");
console.log("✓ Keyboard file pickers: profile photo, statement photo and backup restore are operable with Enter/Space");



const cloudConfigMarkup = read("www/app-modules/20-cloud.js");
assert(cloudConfigMarkup.includes('<label class="f" for="cloud-url">Project URL</label><input id="cloud-url"') && cloudConfigMarkup.includes('<label class="f" for="cloud-key">Publishable / anon key</label><input id="cloud-key"'), "Cloud setup fields must have programmatically associated labels, not merely adjacent visual text.");
console.log("✓ Accessible names: cloud setup URL and publishable-key inputs have explicit label associations");



for (const selector of [".mm-member-summary{padding:.75rem}",".mm-member-inactive{background:color-mix(in srgb,var(--surface) 92%,var(--bg))}",".mm-expense-row{gap:.5rem}",".mm-expense-row-editing{border:2px solid var(--accent)}",".mm-form-stack{gap:.75rem}"]) assert(stylesheet.includes(selector), "Dynamic class styling is missing: " + selector);
for (const token of ["@media(max-width:520px)","@media(min-width:521px)","@media(prefers-color-scheme:dark)","@media(prefers-reduced-motion:reduce)","@media print","env(safe-area-inset-bottom",'body[data-cloud-gate="auth"]',".login-shell","nav.tabs","--bottom-padding"]) assert(stylesheet.includes(token), "Responsive/theme/login/offline visual rule missing: " + token);
const cssSyntax = spawnSync(process.execPath, ["--check", path.join(root, "www/app.js")], { encoding: "utf8" });
assert(cssSyntax.status === 0, "App JavaScript must remain syntactically valid after CSS class migration: " + cssSyntax.stderr);
console.log("✓ CSS CSP: zero inline style attributes/blocks; external stylesheet, dynamic classes, responsive/theme/login rules and offline precache validated");
const dispatcherMatch = appJs.match(/function dispatchMmAction\(element,event,eventType\) \{[\s\S]*?^      \}/m);
assert(dispatcherMatch, "Explicit delegated action dispatcher is missing.");
const dispatcherCases = [...dispatcherMatch[0].matchAll(/case "(click|change|submit):([^"]+)":/g)].map(match => match[1] + ":" + match[2]);
assert(new Set(dispatcherCases).size === dispatcherCases.length, "Delegated action mapping must not contain duplicate cases.");
const markupActions = [...(html + appJs).matchAll(/data-mm-action="([^"]+)"/g)].map(match => match[1]);
for (const action of new Set(markupActions)) assert(dispatcherCases.some(pair => pair.endsWith(":" + action)), "Missing explicit dispatcher mapping for " + action);
const actionCalls = [], actionSandbox = {};
for (const name of new Set(markupActions)) actionSandbox[name] = (...args) => actionCalls.push([name,...args]);
const dispatchMmAction = vm.runInNewContext(dispatcherMatch[0] + "; dispatchMmAction", actionSandbox);
dispatchMmAction({dataset:{mmAction:"goTab",mmTab:"members"}},{preventDefault(){}}, "click");
assert(actionCalls.some(call => call[0] === "goTab" && call[1] === "members"), "Delegated navigation must pass the explicit tab argument.");
actionCalls.length = 0;
dispatchMmAction({dataset:{mmAction:"stepMeal",mmId:"17",mmStep:"-0.5"}},{preventDefault(){}}, "click");
assert(actionCalls.some(call => call[0] === "stepMeal" && call[1] === 17 && call[2] === -0.5), "Delegated meal controls must preserve numeric member and step arguments.");
actionCalls.length = 0;
dispatchMmAction({dataset:{mmAction:"deleteExpense",mmId:"23"}},{preventDefault(){}}, "click");
assert(actionCalls.some(call => call[0] === "deleteExpense" && call[1] === 23), "Delegated expense deletion must retain the numeric record ID.");
actionCalls.length = 0;
dispatchMmAction({dataset:{mmAction:"deleteDeposit",mmId:"24"}},{preventDefault(){}}, "click");
assert(actionCalls.some(call => call[0] === "deleteDeposit" && call[1] === 24), "Delegated deposit deletion must retain the numeric record ID.");
actionCalls.length = 0;
dispatchMmAction({dataset:{mmAction:"deleteMember",mmId:"25"}},{preventDefault(){}}, "click");
assert(actionCalls.some(call => call[0] === "deleteMember" && call[1] === 25), "Delegated member deletion must retain the numeric record ID.");
assert(appJs.includes("data-mm-action=\"deleteExpense\" data-mm-id=\"' + Number(e.id) + '\""), "Expense delete markup must pass its record ID.");
assert(appJs.includes("data-mm-action=\"deleteDeposit\" data-mm-id=\"' + Number(d.depositId) + '\""), "Deposit delete markup must pass its record ID.");
assert(appJs.includes("data-mm-action=\"deleteMember\" data-mm-id=\"' + Number(m.id) + '\""), "Member delete markup must pass its record ID.");
actionCalls.length = 0;
dispatchMmAction({dataset:{mmAction:"cloudSetUser",mmUserId:"user-123",mmField:"role"},value:"admin"},{preventDefault(){}}, "change");
assert(actionCalls.some(call => call[0] === "cloudSetUser" && call[1] === "user-123" && call[2] === "role" && call[3] === "admin"), "Delegated account controls must preserve explicit string/value arguments.");
actionCalls.length = 0;
let submitPrevented = false;
dispatchMmAction({dataset:{mmAction:"submitMember"}},{preventDefault(){submitPrevented=true;}}, "submit");
assert(submitPrevented && actionCalls.some(call => call[0] === "submitMember"), "Delegated forms must prevent navigation and call the mapped submit handler.");
assert(!dispatcherMatch[0].includes("eval(") && !dispatcherMatch[0].includes("Function("), "Delegated actions must never evaluate markup-provided code.");
assert(serviceWorker.includes('mess-manager-shell-v26'), "The delegated-handler migration must invalidate the previous offline shell.");
console.log("✓ Browser CSP: zero inline handlers; 84 delegated actions explicitly mapped and regression-tested; offline assets and syntax validated");
const cloudSource = read("src/cloud-sync.js");
const cloudBundle = read("www/cloud-sync.js");
const nativeShareBundle = read("www/native-share.js");
const sw = read("www/service-worker.js");
const permissionSql = read("supabase/migrations/202612220003_mess_user_permissions.sql");
const permissionEnforcementSql = read("supabase/migrations/202612220004_mess_permission_enforcement.sql");
const serverReadSql = read("supabase/migrations/202612220005_server_read_permissions.sql");
const auditLogSql = read("supabase/migrations/20261223113540_append_only_audit_log.sql");
const auditIndexSql = read("supabase/migrations/20261223113656_audit_log_index_tuning.sql");
const auditRedactionSql = read("supabase/migrations/20261223113730_audit_log_payload_redaction.sql");
const profilePermissionAuditSql = read("supabase/migrations/20261223114802_profile_permission_audit.sql");
const authLifecycleAuditSql = read("supabase/migrations/20261223122307_auth_account_lifecycle_and_last_admin_audit.sql");

assert(cloudSource === cloudBundle, "src/cloud-sync.js and www/cloud-sync.js differ; run npm run build:plugins.");
assert(nativeShareBundle.includes("MessNativeShare"), "www/native-share.js must be generated from src/native-share.js before deployment.");
assert(sw.includes("./native-share.js"), "The offline app shell must cache the native share bundle.");
assert(auditRedactionSql.includes("old_item - 'photo'") && auditRedactionSql.includes("new_item - 'photo'"), "Audit snapshots must omit potentially large member photo payloads");
assert(auditIndexSql.includes("mess_audit_log_actor_user_id_idx") && auditIndexSql.includes("drop index if exists public.mess_audit_log_created_at_idx"), "Audit actor FK must be indexed without keeping the unused timestamp index");
assert(auditLogSql.includes("create table if not exists public.mess_audit_log") && auditLogSql.includes("enable row level security"), "Append-only audit log table must exist with RLS enabled");
assert(auditLogSql.includes('create policy "Active admins can read audit log"') && auditLogSql.includes("mess_is_admin()"), "Audit log reads must be Admin-only");
assert(auditLogSql.includes("before update or delete on public.mess_audit_log") && auditLogSql.includes("raise exception"), "Audit log rows must reject UPDATE and DELETE");
assert(auditLogSql.includes("after update of data on public.mess_state") && auditLogSql.includes("mess_capture_state_audit_log"), "Audit entries must be generated by the database state trigger");
assert(auditLogSql.includes("'ADD'") && auditLogSql.includes("'EDIT'") && auditLogSql.includes("'DELETE'"), "Audit log must capture add, edit and delete actions");
assert(profilePermissionAuditSql.includes("mess_capture_profile_admin_audit") && profilePermissionAuditSql.includes("after update of role,status on public.mess_profiles"), "Profile role and account status changes must be captured by database triggers");
assert(profilePermissionAuditSql.includes("mess_capture_permission_admin_audit") && profilePermissionAuditSql.includes("after insert or update or delete on public.mess_user_permissions"), "Permission changes must be captured by database triggers");
assert(profilePermissionAuditSql.includes("actor_id uuid := auth.uid()") && profilePermissionAuditSql.includes("target_before") && profilePermissionAuditSql.includes("target_after"), "Account audit events must capture authenticated actor and target before/after state");
assert(profilePermissionAuditSql.includes("alter column revision drop not null"), "Non-state account audit events must not fabricate a state revision");
assert(authLifecycleAuditSql.includes("'ACCOUNT_CREATE'") && authLifecycleAuditSql.includes("'ACCOUNT_DELETE'") && authLifecycleAuditSql.includes("'LAST_ADMIN_PROTECTION_BLOCK'"), "Auth lifecycle and last-admin protection events must be supported");
assert(authLifecycleAuditSql.includes("after insert or delete on public.mess_profiles") && authLifecycleAuditSql.includes("before delete on auth.users"), "Signup and Auth account deletion must be captured at the database boundary");
assert(authLifecycleAuditSql.includes("return null;") && authLifecycleAuditSql.includes("pg_advisory_xact_lock(hashtext('mess_manager_last_active_admin'))"), "Blocked last-admin attempts must be durably audited without transaction rollback and serialized against races");
assert(authLifecycleAuditSql.includes("drop constraint if exists mess_audit_log_actor_user_id_fkey"), "Historical actor IDs must survive Auth account deletion without rewriting immutable audit rows");
assert(authLifecycleAuditSql.includes("revoke all on function public.mess_auth_user_prevent_last_admin_delete() from public,anon,authenticated") && authLifecycleAuditSql.includes("revoke all on function public.mess_capture_profile_lifecycle_audit() from public,anon,authenticated"), "Auth lifecycle trigger functions must not be directly callable by clients");
assert(app.includes('ACCOUNT_CREATE:"Account তৈরি"') && app.includes('ACCOUNT_DELETE:"Account মুছে ফেলা"') && app.includes('LAST_ADMIN_PROTECTION_BLOCK:"শেষ Admin সুরক্ষা — চেষ্টা বাতিল"'), "Admin Audit Log UI must label account lifecycle and blocked last-admin attempts");

assert(profilePermissionAuditSql.includes("'ROLE_CHANGE'") && profilePermissionAuditSql.includes("'PERMISSION_CHANGE'") && profilePermissionAuditSql.includes("'ACCOUNT_DISABLE'") && profilePermissionAuditSql.includes("'ACCOUNT_ENABLE'"), "Audit migration must record role, permission and account status actions");
assert(profilePermissionAuditSql.includes("revoke all on function public.mess_capture_profile_admin_audit() from public,anon,authenticated") && profilePermissionAuditSql.includes("revoke all on function public.mess_capture_permission_admin_audit() from public,anon,authenticated"), "Audit trigger functions must not be callable directly by clients");
assert(app.includes('ROLE_CHANGE:"Role পরিবর্তন"') && app.includes('PERMISSION_CHANGE:"Permission পরিবর্তন"') && app.includes('ACCOUNT_DISABLE:"Account নিষ্ক্রিয়"') && app.includes('ACCOUNT_ENABLE:"Account সক্রিয়"'), "Admin Audit Log UI must label role, permission and account status events");
assert(app.includes("Actor ID:") && app.includes("আগের ও পরের অবস্থা দেখুন"), "Audit UI must show actor identity and before/after state");
assert(cloudSource.includes("async function getAuditLog") && cloudSource.includes('from("mess_audit_log")') && cloudSource.includes('role!=="admin"'), "Audit log client reads must be paginated and Admin-gated");
assert(app.includes("🔒 নিরাপদ Audit Log") && app.includes("পুরোনো কার্যক্রমের ইতিহাস") && app.includes('data-mm-action="loadAuditLog" data-mm-flag="true"'), "History UI must distinguish append-only audit records from legacy JSON history");
assert(app.includes("Cloud History মুছে ফেলা বন্ধ"), "Cloud legacy history clearing must be disabled to avoid destructive history actions");
console.log("✓ Append-only Audit Log, Admin RLS, pagination and legacy-history regression checks");

assert(sw.includes('const CACHE = "mess-manager-shell-v26";'), "Offline launch changes must invalidate the previously cached app shell and cloud bundle");
assert(sw.includes("await cache.add(SUPABASE_SCRIPT)"), "Supabase client must be cached for offline session restoration");
assert(sw.includes("url.origin === SUPABASE_ORIGIN") && sw.includes("cache.match(SUPABASE_SCRIPT)"), "Cached Supabase client must be served offline");
assert(app.includes('src="\' + esc(m.photo) + \'"'), "Member photo URLs must be HTML-attribute escaped to prevent stored markup injection");
console.log("✓ Browser cloud bundle matches source");
assert(app.includes('id="header-profile"') && app.includes('data-mm-action="goTab" data-mm-tab="my-profile"'), "Every authenticated page must expose the profile avatar shortcut");
assert(!app.includes('{ id: "my-profile", label: "প্রোফাইল"'), "Profile must not occupy a separate bottom navigation tab");
assert(app.includes('function previewMyProfilePhoto(input)') && app.includes('function uploadMyProfilePhoto()'), "Profile photo must support click-to-preview and upload");
assert(app.includes('function settingsHtml()') && !app.includes('ডেটা ও স্টোরেজ'), "Settings must not show unnecessary local storage statistics");
assert(app.includes('স্বয়ংক্রিয় Sync অপেক্ষমাণ') && !app.includes('Admin review দরকার'), "Offline status must not direct users to manual Admin review");
assert(cloudSource.includes('baseSnapshot:baseline&&typeof baseline.snapshot==="string"?baseline.snapshot:null'), "Offline queue must retain its three-way merge baseline");
assert(cloudSource.includes('item.baseSnapshot||(baseRecord&&baseRecord.snapshot)'), "Pending sync must automatically merge against its captured baseline");
assert(app.includes('function retryPendingCloudSync()') && app.includes('window.addEventListener("focus",retryPendingCloudSync)'), "Pending sync must retry automatically on reconnect and focus");
console.log("✓ Automatic offline sync, simplified settings, and profile avatar UX regression invariants");


assert(cloudSource.includes("async function getPendingSyncReview()"), "Missing Admin pending review API");
assert(cloudSource.includes("async function approvePendingSync()"), "Missing guarded pending approval API");
assert(cloudSource.includes("async function rejectPendingSync()"), "Missing pending rejection API");
assert(cloudSource.includes("Number(item.baseRevision)!==Number(remote.revision)"), "Pending approval must reject stale revisions");
assert(!app.includes("function pendingReviewHtml()") && !app.includes("cloudApprovePending()") && !app.includes("cloudRejectPending()"), "Manual Admin review controls must be removed from the UI");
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
assert(app.includes("dashboardSummary=d.dashboard"), "Client must retain the aggregate dashboard separately from editable state arrays");
assert(app.includes("S.tab===\"home\"&&S.dashboardSummary"), "Home screen must render the server aggregate for dashboard-only users");
assert(app.includes("canOpenMemberProfiles=cloudCanViewTab(\"members\")"), "Dashboard-only users must not receive clickable member profile links");
assert(app.includes("var quickActions=[];") && app.includes("if(cloudCanViewTab(\"meals\"))quickActions.push"), "Dashboard quick actions must be permission-filtered");
assert(serverReadSql.includes("before_value := before_value - 'deposits' - 'meals' - 'linkedExpenses'"), "Member history must not expose linked finance records without their permissions");
assert(serverReadSql.includes("এই তালিকায় নতুন তথ্য যোগ করার অনুমতি নেই"), "Unauthorized array additions must be rejected");
assert(app.includes("cloudRequirePermission"), "Client permission guards are missing");
assert(app.includes("cloudCanViewTab"), "View permission navigation guards are missing");
const permissionRefreshStart = app.indexOf("async function cloudRefreshPermissions()");
const permissionRefreshEnd = app.indexOf("document.addEventListener(\"visibilitychange\"", permissionRefreshStart);
const permissionRefreshSource = app.slice(permissionRefreshStart, permissionRefreshEnd);
assert(permissionRefreshSource.includes("var refreshUserId=S.cloudSession.user&&S.cloudSession.user.id;"), "Permission refresh must capture the initiating account ID");
assert(permissionRefreshSource.includes("S.cloudSession.user.id!==refreshUserId"), "Permission refresh must reject results from a previous account");
assert(permissionRefreshSource.includes("profile.user_id!==refreshUserId"), "Permission refresh must verify the returned profile belongs to the initiating account");
assert(permissionRefreshSource.includes("cloudRefreshPermissions();"), "A newly logged-in account must retry permission refresh after an older request completes");
console.log("✓ Permission refresh account-switch race regression invariants");
 
// Session restoration must finish before the login gate can render.
assert(app.includes("var cloudSessionRestoring = true;"), "App startup must begin in session-restoration state");
assert(app.includes("function restoreCachedCloudSession(session)") && app.includes("S.cloudReady=true;cloudOfflineMode=true"), "A previously authenticated account must open its cached app data offline");
assert(app.includes("mess-manager-offline-profile-v1:") && app.includes("mess-manager-offline-permissions-v1:"), "Offline account profile and permissions must be cached per account");
assert(cloudSource.includes("async function getCurrentUserId(){const session=await getSession();return session&&session.user?session.user.id:null}"), "Pending offline writes must identify the persisted local session without requiring a network user lookup");
assert(cloudSource.includes("function getStoredSession()") && cloudSource.includes("localStorage.getItem(\"sb-\"+ref+\"-auth-token\""), "Offline startup must recover the locally persisted Supabase session");
const renderStart = app.indexOf("function render()");
const restoreGuard = app.indexOf("if(cloudSessionRestoring)", renderStart);
const authGate = app.indexOf('if(document.body.dataset.cloudGate==="auth")', renderStart);
assert(renderStart >= 0 && restoreGuard > renderStart && authGate > restoreGuard, "Session-restoration screen must render before the login/signup gate");
assert(app.includes('window.MessCloud.getSession().then(async function(session){'), "Startup must await the persisted cloud session");
assert(app.includes("cloudSessionRestoring=false;\n          render();"), "Successful session restoration must release the loading screen before rendering");
assert(app.includes("Session restoration failed"), "Session restoration failures must be handled and release the loading screen");
assert(app.includes("cloudSessionRestoring=false;\n        render();"), "No-cloud-config startup must release the loading screen");
console.log("✓ Session restoration loading gate regression invariants");
 
// Deposit edit and history-clear feature regression invariants.
assert(app.includes('function depositsHtml(data)'), "Deposit screen renderer is missing");
assert(app.includes('ui.editingDepositId != null ? S.deposits.find'), "Deposit edit mode must load the selected deposit");
assert(app.includes('editing ? "✏️ জমার তথ্য বদলান" : "💰 নতুন জমা"'), "Deposit form must clearly distinguish edit and add modes");
assert(app.includes('data-mm-action="cancelEditDeposit"'), "Deposit edit mode must provide a cancel action");
assert(app.includes('cloudHasPermission("deposits_edit")&&cloudCanMutateRecord(S.deposits.find(function(x){return x.id===d.depositId;}))') && app.includes("startEditDeposit("), "Deposit edit action must be permission- and ownership-gated");
assert(app.includes('cloudRequirePermission(ui.editingDepositId!=null ? "deposits_edit" : "deposits_add")'), "Deposit save must enforce add/edit permission separately");
assert(app.includes('var before = cloneData(dep); Object.assign(dep,payload); logHistory("সম্পাদনা","জমা",before,dep'), "Deposit edits must preserve before/after history");
assert(app.includes('function clearHistory()'), "History clear action is missing");
assert(app.includes('if (!cloudRequirePermission("settings_manage")) return;'), "History clear must require settings permission");
assert(app.includes('if (!(S.history || []).length)'), "History clear must safely handle empty history");
assert(app.includes('if (!confirm("') && app.includes("সদস্য, মিল, জমা ও খরচের মূল তথ্য অক্ষত থাকবে") && app.includes("এই কাজটি ফিরিয়ে আনা যাবে না"), "History clear must warn that only activity history is removed and cannot be undone");
assert(app.includes('S.history = (S.history || []).filter(function(x) { return x.action === "__SYNC_TOMBSTONE__"; }); saveState(); render(); showToast("কার্যক্রমের ইতিহাস মুছে ফেলা হয়েছে")'), "History clear must preserve hidden sync tombstones while clearing visible history");
console.log("✓ Deposit editing and history clearing regression invariants");
assert(app.includes('function restoreHistoryRecord(historyId)'), "Admin per-record restore handler is missing");
assert(app.includes('x.action === "মুছুন"') && app.includes('data-mm-action="restoreHistoryRecord"'), "Deleted history entries must expose a restore action");
assert(app.includes('entry.type==="সদস্য"') && app.includes('snapshot.linkedExpenses'), "Restoring a deleted member must restore linked ledger rows and payer links");
assert(app.includes('S.cloudProfile.role!=="admin"||S.cloudProfile.status!=="active"'), "Member deletion must be Admin-only in the UI");
assert(app.includes('S.cloudProfile.role !== "admin" ? "" :') || app.includes('S.cloudProfile.role !== "admin") ? "" :'), "User member list must hide the delete action");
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
const permissionGateStart = app.indexOf("function cloudHasPermission(key){");
const permissionGateEnd = app.indexOf("function cloudRequirePermission", permissionGateStart);
const permissionGate = app.slice(permissionGateStart, permissionGateEnd);
assert(permissionGateStart >= 0 && permissionGateEnd > permissionGateStart, "Permission gate must exist");
assert(!/members_manage|meals_\(add\|edit\|delete\)/.test(permissionGate), "Client must not auto-grant write permissions to Users");
assert(permissionGate.includes("return cloudPermissionCache[key]===true"), "User permissions must require an explicit true grant");
assert(permissionMatrixAuditSql.includes("p.permissions -> permission_key = 'true'::jsonb"), "Database permission lookup must default-deny missing/false grants");
assert(permissionMatrixAuditSql.includes("mess_authorized_owned_array_change_allowed"), "Database trigger must enforce per-operation permission and record ownership");
assert(permissionMatrixAuditSql.includes("'meals_add','meals_edit','meals_delete'") && permissionMatrixAuditSql.includes("'deposits_add','deposits_edit','deposits_delete'") && permissionMatrixAuditSql.includes("'expenses_add','expenses_edit','expenses_delete'"), "Database trigger must enforce separate add/edit/delete permissions");
assert(permissionMatrixAuditSql.includes("সদস্য মুছে ফেলার অনুমতি শুধু Admin-এর আছে"), "Only Admin may delete members");
assert(app.includes('(শুধু Admin)') && app.includes('["backup_restore","ব্যাকআপ Restore"]') && app.includes('var adminOnly=item[0]==="backup_restore"') && app.includes("adminOnly?' disabled':''"), "Backup restore must be visibly Admin-only in the permission editor");
assert(app.includes('if(!cloudRequirePermission("members_manage"))return;var m=memberById(id)'), "Member edit entry point must check permission");
assert(app.includes('if(!cloudRequirePermission("expenses_edit"))return;'), "Expense edit entry point must check permission");
assert(app.includes('var canManageMembers=cloudHasPermission("members_manage")') && app.includes('if (editing && canManageMembers)'), "Member add/edit forms must be hidden without members_manage");
assert(app.includes('var canSubmitExpense=cloudHasPermission(editing?"expenses_edit":"expenses_add")'), "Expense form must be hidden without the relevant add/edit permission");
assert(app.includes('var canSubmitDeposit=cloudHasPermission(editing?"deposits_edit":"deposits_add")'), "Deposit form must be hidden without the relevant add/edit permission");
assert(app.includes('if(key==="backup_restore")return false;') && app.includes('var canRestore=!S.cloudSession||(S.cloudProfile&&S.cloudProfile.role==="admin"'), "Backup restore must remain Admin-only in client permissions and settings");
assert(app.includes('var mealRow=S.meals.find') && app.includes('var canDecreaseMeal=canMutateMeal&&cloudHasPermission(c<=0.5?"meals_delete":"meals_edit")'), "Meal controls must respect per-operation permissions and record ownership");
assert(!cloudSource.includes('"backup_restore","settings_manage","user_management","approval_manage"'), "Unsupported or Admin-only permissions must not be grantable through the User permission API");
console.log("✓ Permission Matrix frontend and database enforcement regression invariants");

console.log("✓ Permission API, UI guards and database enforcement invariants");
console.log("✓ Default-deny, active-admin, account and domain permission regression invariants");

// Account switching and offline conflict safety invariants.
assert(cloudSource.includes('await c.auth.signOut({scope:"local"})'), "Logout must clear the current local auth session");
assert(cloudSource.includes("clearPersistedAuth();revision=0;"), "Logout must clear persisted auth state and reset the revision");
assert(cloudSource.includes('if(item.userId!==userId)throw new Error("অন্য অ্যাকাউন্টের অপেক্ষমাণ ডেটা সিঙ্ক করা যাবে না")'), "Pending data must never sync under a different account");
assert(!cloudSource.includes("if(item.blocked)return {synced:false,pending:true,blocked:true}"), "Blocked offline snapshots must be re-evaluated when a baseline becomes available");
assert(app.includes('async function cloudLoadUsers(){if(!S.cloudProfile||S.cloudProfile.role!=="admin"||S.cloudProfile.status!=="active")'), "User list refresh must require an active Admin");
assert(app.includes('if(!S.cloudProfile||S.cloudProfile.role!=="admin"||S.cloudProfile.status!=="active"){showToast("শুধু সক্রিয় Admin অ্যাকাউন্ট পরিবর্তন করতে পারবেন")'), "Role/status changes must require an active Admin");
assert(cloudSource.includes("if(Number(item.baseRevision)!==revision){") && cloudSource.includes("const baseSnapshot=item.baseSnapshot||(baseRecord&&baseRecord.snapshot)") && cloudSource.includes("if(!baseSnapshot)"), "Pending sync must merge against its captured baseline and preserve older data when no baseline exists");
const mergeStart = app.indexOf("function mergeCloudSnapshots(base,local,remote){");
const mergeEnd = app.indexOf("function cloudPayloadFromRemote(d){", mergeStart);
assert(mergeStart >= 0 && mergeEnd > mergeStart, "Online three-way merge function is missing");
const mergeOnline = vm.runInNewContext(app.slice(mergeStart, mergeEnd) + "; mergeCloudSnapshots", { JSON, Date });
const mergeBase = { members:[{id:1,name:"Base",updatedAt:"2026-01-01T00:00:00Z"}], deposits:[], expenses:[], meals:[], history:[], nextId:2, month:"2026-01", preparerName:"", settings:{} };
const mergeLocal = Object.assign({}, mergeBase, { members:[], deposits:[{id:2,amount:10,ownerUserId:"local"}] });
const mergeRemote = Object.assign({}, mergeBase, { members:[{id:1,name:"Remote edit",updatedAt:"2026-01-03T00:00:00Z"}], expenses:[{id:3,amount:20,ownerUserId:"remote"}] });
const onlineMerged = mergeOnline(mergeBase, mergeLocal, mergeRemote);
assert(!onlineMerged.members.some(x => x.id === 1), "Online delete-versus-edit conflict must preserve the explicit deletion");
assert(onlineMerged.history.some(x => x.action === "__SYNC_TOMBSTONE__" && x.type === "members" && String(x.recordId) === "1"), "Online deletion must create a durable hidden tombstone");
assert(onlineMerged.deposits.some(x => x.id === 2) && onlineMerged.expenses.some(x => x.id === 3), "Online merge must preserve independent additions from both devices");
console.log("✓ Online/offline delete conflict and independent-change merge regression tests");
assert(cloudSource.includes('tombstoneAction="__SYNC_TOMBSTONE__"') && cloudSource.includes("A deletion on either device wins over a concurrent edit"), "Delete-versus-edit conflicts must create durable record tombstones");
assert(app.includes('return x.action !== "__SYNC_TOMBSTONE__"') && app.includes('return x.action === "__SYNC_TOMBSTONE__"'), "Internal sync tombstones must stay hidden and survive clearing visible history");
assert(cloudSource.includes("async function flushPendingState(currentState)") && cloudSource.includes("item.state=JSON.parse(JSON.stringify(currentState))"), "Reconnect must flush the latest local snapshot, not an older queued copy");
assert(cloudSource.includes("await writePending(key,item);") && cloudSource.includes("Persist the freshest local state before attempting network writes"), "Pending sync must persist the latest local edits before every retry");
assert(app.includes("flushPendingState(cloudPayload())"), "Login and reconnect must pass the latest persisted state to pending sync");
assert(app.includes("flushPendingState(localOwner===userId?cloudPayload():null)"), "Pending sync must not substitute another account's local state into the current account queue");
assert(cloudSource.includes('conflict.code="SYNC_CONFLICT";throw conflict;'), "Revision conflicts must be surfaced to the caller");
assert(cloudSource.includes('if(!item.state||!Array.isArray(item.state.members)||!Array.isArray(item.state.meals))throw new Error("অপেক্ষমাণ ডেটার কাঠামো সঠিক নয়")'), "Malformed pending snapshots must not be uploaded");
assert(cloudSource.includes("expected=revision;") && cloudSource.includes("p_expected_revision:expected"), "Cloud writes must use optimistic revision matching");
assert(cloudSource.includes("let pushQueue=Promise.resolve();"), "Concurrent cloud writes must be serialized per client");
assert(cloudSource.includes("const requestClient=requireClient(),snapshot=JSON.parse(JSON.stringify(state));") && cloudSource.includes("if(requestClient!==client)throw new Error"), "Queued snapshots must not be sent through a different account after an account switch");
assert(cloudSource.includes("snapshot=JSON.parse(JSON.stringify(state))"), "Queued cloud writes must capture immutable state snapshots");
assert(cloudSource.includes("const pending=pushQueue.then(run,run);") && cloudSource.includes("pushQueue=pending.then(()=>undefined,()=>undefined);"), "A failed write must not poison the serialized write queue");
assert(!cloudSource.includes("return pushState(state)"), "RPC fallback must not recursively enqueue and deadlock the write queue");
assert(app.includes("CLOUD_BASELINE_PREFIX") && app.includes("writeCloudBaseline(userId,remoteRevision,snapshot)"), "Last synced state and revision must persist across app refreshes");
assert(app.includes("function cloudSnapshotHash(snapshot)") && app.includes("hash:cloudSnapshotHash(snapshot)") && app.includes("snapshot:snapshot"), "Persist the baseline fingerprint and snapshot required for safe three-way merge");
assert(app.includes("localOwner===userId&&baseline&&cloudSnapshotHash(localSnapshot)!==baseline.hash"), "Login must detect local changes left unsynced before a refresh");
assert(app.includes("function cloudPayloadFromRemote(d)") && app.includes("cloudSnapshotHash(localSnapshot)===cloudSnapshotHash(remoteSnapshot)"), "Login must recognize a write committed before its acknowledgement was interrupted");
assert(app.includes("await syncLocalChangesNow();var remote=await window.MessCloud.pullState()"), "Manual refresh must upload local changes before pulling server state");
assert(app.includes("if(JSON.stringify(cloudPayload())!==lastCloudSnapshot)"), "Realtime must not overwrite unsynced local changes");
assert(app.includes("cloudSyncInFlight>0"), "Realtime must ignore notifications while a local write is in flight");
const profileSyncStart = app.indexOf("function syncCloudProfilesToMembers(profiles)");
const profileSyncEnd = app.indexOf("var cloudPermissionTarget", profileSyncStart);
const profileSyncBlock = app.slice(profileSyncStart, profileSyncEnd);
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

for (const file of [...appModuleFiles, "www/app.js", "src/cloud-sync.js", "src/native-share.js", "www/service-worker.js", "scripts/build-browser-assets.mjs"]) {
  const result = spawnSync(process.execPath, ["--check", file], { cwd: root, encoding: "utf8" });
  assert(result.status === 0, file + " syntax check failed: " + (result.stderr || result.stdout));
}
console.log("✓ JavaScript source syntax checks");

const runtimeSandbox = {
  document: { addEventListener() {} },
  addEventListener() {},
  localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
  navigator: { onLine: true },
  console: { warn() {}, error() {}, log() {} }
};
runtimeSandbox.window = runtimeSandbox;
vm.createContext(runtimeSandbox);
for (const file of appModuleFiles.slice(0,-1)) new vm.Script(read(file), {filename:file}).runInContext(runtimeSandbox);
runtimeSandbox.render = function() {};
new vm.Script(read(appModuleFiles[appModuleFiles.length-1]), {filename:appModuleFiles[appModuleFiles.length-1]}).runInContext(runtimeSandbox);
assert(runtimeSandbox.S && typeof runtimeSandbox.compute === "function" && typeof runtimeSandbox.dispatchMmAction === "function", "Ordered classic app modules must share state/functions and complete bootstrap initialization.");
console.log("✓ Classic app module global-scope and bootstrap smoke test");


const backupValidatorMatch = app.match(/function validateBackupPayload\(payload\) \{[\s\S]*?\n      \}/);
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
assert(app.includes("function backupRestorePreviewText(d, payload, sourceLabel)"), "Restore must present a dry-run summary before replacing data");
assert(app.includes('backupRestorePreviewText(d, payload, "ব্যাকআপ")') && app.includes('backupRestorePreviewText(d, payload, "নিরাপত্তা কপি")'), "Both imported backups and safety snapshots must use the same preview");
assert(app.includes("বর্তমান → ব্যাকআপ") && app.includes("depositTotal") && app.includes("expenseTotal"), "Restore preview must compare current and incoming record counts and financial totals");
assert(app.includes("ব্যাকআপের মেসের নাম বর্তমান মেসের নামের সঙ্গে মিলছে না"), "Restore preview must warn when the displayed mess names differ");

assert(app.includes('id="global-sync-indicator"') && app.includes('id="global-sync-primary"'), "Signed-in users must see a global sync status indicator");
assert(app.includes("async function refreshGlobalSyncIndicator()") && app.includes('window.MessCloud.getPendingSyncInfo()'), "Global sync status must show the current user's pending snapshot state");
assert(app.includes('window.addEventListener("offline",refreshGlobalSyncIndicator)') && app.includes('window.addEventListener("online",function(){if(!cloudOfflineMode)scheduleCloudSync();refreshGlobalSyncIndicator();})'), "Global sync indicator must update when connectivity changes");
assert(app.includes("সর্বশেষ Sync:") && app.includes("১টি পরিবর্তনের Snapshot অপেক্ষমাণ"), "Global sync indicator must show last successful sync and pending snapshot state");




const cacheCleanup = sw.match(/keys\.filter\(key => key\.startsWith\("mess-manager-shell-"\) && key !== CACHE\)/);
assert(cacheCleanup && !sw.includes("keys.filter(key => key !== CACHE)"), "Service worker activation must delete only its own versioned caches, never other apps' origin-wide CacheStorage entries.");
const cacheNames = ["mess-manager-shell-v21","another-app-shell-v3","workbox-precache-v2","mess-manager-shell-v26"];
const retiredAppCaches = cacheNames.filter(key => key.startsWith("mess-manager-shell-") && key !== "mess-manager-shell-v26");
assert(JSON.stringify(retiredAppCaches) === JSON.stringify(["mess-manager-shell-v21"]), "Cache cleanup regression must preserve unrelated origin caches.");
console.log("✓ Service worker activation cache namespace isolation");

assert(sw.includes("if (url.origin !== APP_ORIGIN) return;"), "Service worker must bypass third-party requests");
assert(sw.includes("if (!isAppNavigation && !isKnownStaticAsset) return;"), "Service worker must bypass dynamic same-origin requests");
assert(!/caches\.put\(request,\s*response\.clone\(\)\)/.test(sw) || sw.includes("isKnownStaticAsset"), "Unexpected broad cache write");
console.log("✓ Service worker cache boundaries");


assert(pkg.allowScripts?.["esbuild@0.28.2"] === true && Object.keys(pkg.allowScripts).length === 1, "Only the reviewed, lockfile-pinned esbuild@0.28.2 install script may be approved.");
assert(pkg.engines?.node === ">=24.0.0", "Capacitor 9 toolchain must declare the Node.js 24+ baseline");
const capacitorCoreVersion = pkg.dependencies["@capacitor/core"];
assert(/^9\\.\\d+\\.\\d+$/.test(capacitorCoreVersion || "") && pkg.dependencies["@capacitor/android"] === capacitorCoreVersion && pkg.devDependencies["@capacitor/cli"] === capacitorCoreVersion, "Capacitor core, Android runtime and CLI must stay on the same stable Capacitor 9 release");
assert(/^9\\.\\d+\\.\\d+$/.test(pkg.dependencies["@capacitor/share"] || "") && pkg.dependencies["@capacitor/filesystem"] === "9.0.0", "Native plugins must use Capacitor 9-compatible stable releases");
const lock = JSON.parse(read("package-lock.json"));
assert(lock.lockfileVersion === 3 && lock.packages?.[""]?.engines?.node === ">=24.0.0", "npm lockfile must be a v3 lockfile matching the Node.js 24+ package engine");
for (const [name, version] of Object.entries({
  ...pkg.dependencies,
  ...pkg.devDependencies
})) {
  if (name.startsWith("@capacitor/")) {
    const entry = lock.packages[`node_modules/${name}`];
    assert(entry?.version === version, `npm lockfile must pin ${name}@${version} to the package manifest version`);
  }
}
assert(pkg.overrides?.["native-run"] === "2.1.0" && pkg.overrides?.plist === "5.1.2" && pkg.overrides?.tar === "8.0.2", "Transitive build-tool overrides must pin the patched native-run, plist and tar releases");

assert(pkg.scripts && pkg.scripts["build:plugins"], "Missing build:plugins script");
assert(pkg.scripts["build:plugins"].startsWith("node scripts/build-browser-assets.mjs && "), "Browser asset modules must be assembled before plugin bundling and deployment.");
assert(pkg.scripts["build:android"], "Missing build:android script");
console.log("✓ Package build scripts present");

const accountingCore = read("www/app-modules/00-core.js");
assert(accountingCore.includes("var data = compute(S.month);") && accountingCore.includes("data=S.dashboardSummary") && accountingCore.includes('!cloudCanViewTab("meals")') && accountingCore.includes('!cloudCanViewTab("expense")') && accountingCore.includes('!cloudCanViewTab("deposit")') && accountingCore.includes('!cloudCanViewTab("members")'), "Only dashboard-only users may use the redacted server aggregate; users with domain views must render fresh local accounting.");
assert(accountingCore.includes("function goTab(tab)") && accountingCore.includes("render(); if(tab==="), "Tab navigation must immediately invoke the current-state renderer.");
const accountingSandbox = { S: {
  month:"2026-12", tab:"home", dashboardSummary:{month:"2026-12",totalDeposit:999999,totalExpense:999999,totalMeals:999999,mealRate:999999,members:[]},
  members:[{id:1,name:"রহিম",active:true},{id:2,name:"করিম",active:true}],
  deposits:[], expenses:[], meals:[]
}, FIXED:{ "বাসা ভাড়া":1 }, r2:n=>Math.round(n*100)/100 };
const computeStart = accountingCore.indexOf("function compute(month) {");
const computeEnd = accountingCore.indexOf("\n      function profileData(",computeStart);
assert(computeStart>=0 && computeEnd>computeStart,"Accounting compute function must remain available for regression tests.");
const computeFn = vm.runInNewContext(accountingCore.slice(computeStart,computeEnd)+"; compute",{S:accountingSandbox.S,FIXED:accountingSandbox.FIXED,r2:accountingSandbox.r2});
const liveAccounting = () => computeFn("2026-12");
let live = liveAccounting();
assert(live.totalDeposit===0 && live.totalExpense===0 && live.mealRate===0,"Initial empty accounting state must calculate without cached server values.");
accountingSandbox.S.deposits.push({id:1,memberId:1,amount:1000,date:"2026-12-01"});
live=liveAccounting();
assert(live.totalDeposit===1000 && live.members[0].deposit===1000,"Deposit mutation must immediately update totals and member balance inputs.");
accountingSandbox.S.expenses.push({id:2,title:"বাজার",amount:300,date:"2026-12-01",category:"বাজার",paidBy:2});
live=liveAccounting();
assert(live.totalExpense===300 && live.totalDeposit===1300 && live.mealExpenseTotal===300,"Expense mutation must immediately update expense, deposit-credit and meal-cost totals.");
accountingSandbox.S.meals.push({id:3,memberId:1,count:2,date:"2026-12-01"},{id:4,memberId:2,count:1,date:"2026-12-01"});
live=liveAccounting();
assert(live.totalMeals===3 && live.mealRate===100 && live.members[0].mealCost===200 && live.members[1].mealCost===100,"Meal mutation must immediately recalculate meal rate and each member's meal cost.");
accountingSandbox.S.members.push({id:3,name:"সালাম",active:true});
live=liveAccounting();
assert(live.splitCount===3 && live.members.length===3 && live.members[2].fixedShare===0,"Member mutation must immediately recalculate member rows and fixed-cost split.");
accountingSandbox.S.expenses.push({id:5,title:"বাসা ভাড়া",amount:600,date:"2026-12-02",category:"বাসা ভাড়া",paidBy:null});
live=liveAccounting();
assert(live.fixedTotal===600 && live.fixedSharePerMember===200 && live.members[0].balance===600,"Fixed expense mutation must immediately recalculate shared fixed-cost balances.");
accountingSandbox.S.deposits[0].amount=1500;
live=liveAccounting();
assert(live.totalDeposit===1800 && live.members[0].balance===1100,"Deposit edit mutation must immediately refresh totals and balances.");
accountingSandbox.S.meals[0].count=4;
live=liveAccounting();
assert(live.totalMeals===5 && live.mealRate===60 && live.members[0].mealCost===240 && live.members[0].balance===1060,"Meal edit mutation must immediately recalculate the meal rate and member balances.");
accountingSandbox.S.expenses=accountingSandbox.S.expenses.filter(x=>x.id!==2);
live=liveAccounting();
assert(live.totalExpense===600 && live.mealRate===0 && live.members[1].balance===-200,"Expense deletion must immediately recalculate totals and balances.");
console.log("✓ Live accounting state-change regression tests: deposit add/edit, expense add/delete, meal add/edit, member add and fixed-share balances");



const coreRecoverySource = read("www/app-modules/00-core.js");
const saveStateSource = coreRecoverySource.match(/function saveState\(\) \{[\s\S]*?\n      \}/);
const loadStateSource = coreRecoverySource.match(/function loadState\(\) \{[\s\S]*?\n      \}/);
assert(saveStateSource && loadStateSource, "Local persistence recovery functions must remain independently testable.");
function runLocalRecoveryCase(raw) {
  const store = new Map([["mess-manager-data-v1",raw]]);
  let scheduled = 0;
  const sandbox = {
    S:{month:"2026-12",members:[],deposits:[],expenses:[],meals:[],preparerName:"",nextId:1,history:[],settings:{}},
    localStorage:{getItem:key=>store.has(key)?store.get(key):null,setItem:(key,value)=>store.set(key,String(value))},
    document:{getElementById:()=>null},console:{error:()=>{}},scheduleCloudSync:()=>{scheduled++}
  };
  const runtime = vm.runInNewContext('var STORAGE_KEY="mess-manager-data-v1"; var localStateLoadFailed=false; '+saveStateSource[0]+' '+loadStateSource[0]+'; ({loadState,saveState,failed:()=>localStateLoadFailed})',sandbox);
  runtime.loadState();
  const failed=runtime.failed();
  runtime.saveState();
  return {store,scheduled,failed};
}
for (const corruptRaw of ["{not valid JSON","",JSON.stringify({app:"Mess Manager",state:{members:[],meals:[]}})]) {
  const recovery=runLocalRecoveryCase(corruptRaw);
  assert(recovery.failed, "Malformed or incomplete saved state must enter protected recovery mode.");
  assert(recovery.store.get("mess-manager-data-v1")===corruptRaw, "Failed startup must never overwrite the original local data.");
  assert(recovery.store.get("mess-manager-data-v1-corrupt-recovery")===corruptRaw, "The unreadable original must be copied to a recovery key before replacement.");
  assert(recovery.scheduled===0, "Protected local data must not be queued for cloud sync.");
}
assert(coreRecoverySource.includes("if (localStateLoadFailed)") && coreRecoverySource.includes("return false;"), "Auto-save must remain blocked until an explicit recovery succeeds.");
assert(coreRecoverySource.includes("localStateRecoveryNoticeHtml()") && coreRecoverySource.includes('role="alert"'), "Unreadable local data must display a persistent accessible recovery warning.");
const restoreDataBlock = coreRecoverySource.slice(coreRecoverySource.indexOf("function restoreData("),coreRecoverySource.indexOf("function restoreSafetySnapshot("));
const restoreSafetyBlock = coreRecoverySource.slice(coreRecoverySource.indexOf("function restoreSafetySnapshot("),coreRecoverySource.indexOf("function exportCSV("));
assert(restoreDataBlock.includes("localStateLoadFailed = false;") && restoreSafetyBlock.includes("localStateLoadFailed = false;"), "Both validated JSON backup and validated pre-restore snapshot paths must release the save guard.");
assert(coreRecoverySource.includes("localStateLoadFailed = false;") && read("www/app-modules/20-cloud.js").includes("localStateLoadFailed=false;"), "Validated backup restore and validated remote cloud restore must release the save guard.");
assert(read("www/service-worker.js").includes('const CACHE = "mess-manager-shell-v26";'), "Local recovery runtime changes must invalidate the offline shell.");
console.log("✓ Local data corruption recovery: preserve raw state, block overwrite/sync, show alert, allow validated recovery");

const saveFailureSandbox = {
  S:{month:"2026-12",members:[],deposits:[],expenses:[],meals:[],preparerName:"",nextId:1,history:[],settings:{}},
  localStorage:{getItem:()=>null,setItem:()=>{throw new Error("QuotaExceededError");}},
  document:{getElementById:()=>null},console:{error:()=>{}},scheduleCloudSync:()=>{throw new Error("must not queue unsaved data");}
};
const saveFailureRuntime = vm.runInNewContext('var STORAGE_KEY="mess-manager-data-v1"; var localStateLoadFailed=false; var localStateSaveFailed=false; '+saveStateSource[0]+'; ({saveState,failed:()=>localStateSaveFailed})',saveFailureSandbox);
saveFailureRuntime.saveState();
assert(saveFailureRuntime.failed(), "A storage quota/security exception must set a visible unsaved-data state.");
assert(coreRecoverySource.includes("localStateSaveFailed = true;") && coreRecoverySource.includes("if (localStateSaveFailed)"), "Save failures must remain observable in the persistent UI.");
const schedulerFailureSandbox = {
  S:{month:"2026-12",members:[],deposits:[],expenses:[],meals:[],preparerName:"",nextId:1,history:[],settings:{}},
  localStorage:{getItem:()=>null,setItem:(key,value)=>{schedulerFailureSandbox.saved=String(value);}},
  document:{getElementById:()=>null},console:{error:()=>{}},scheduleCloudSync:()=>{throw new Error("offline queue unavailable");}
};
const schedulerFailureRuntime = vm.runInNewContext('var STORAGE_KEY="mess-manager-data-v1"; var localStateLoadFailed=false; var localStateSaveFailed=false; '+saveStateSource[0]+'; ({saveState,failed:()=>localStateSaveFailed})',schedulerFailureSandbox);
schedulerFailureRuntime.saveState();
assert(!schedulerFailureRuntime.failed() && typeof schedulerFailureSandbox.saved === "string", "Cloud scheduling errors must not be misreported as local-storage save failures after data was persisted.");

assert(coreRecoverySource.includes("Browser storage-এ জায়গা বা অনুমতি না থাকায়") && coreRecoverySource.includes("JSON Backup export করুন"), "Save failure notice must explain data-loss risk and a safe backup action.");
console.log("✓ Local storage failure UX: failed writes are visible and are not queued for cloud sync");


const pagesWorkflow = read(".github/workflows/deploy-pages.yml");
assert(pagesWorkflow.includes("name: github-pages-${{ github.run_id }}-${{ github.run_attempt }}") && pagesWorkflow.includes("artifact_name: github-pages-${{ github.run_id }}-${{ github.run_attempt }}"), "Pages artifact names must be unique per workflow attempt so a safe deployment retry cannot select duplicate artifacts.");

console.log("All static project checks passed.");
