import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const appModules = [
  "www/app-modules/00-core.js",
  "www/app-modules/10-ledger.js",
  "www/app-modules/20-cloud-sync.js",
  "www/app-modules/21-cloud-ui.js",
  "www/app-modules/22-cloud-permissions.js",
  "www/app-modules/30-settings.js",
  "www/app-modules/40-statements.js",
  "www/app-modules/50-bootstrap.js"
];
const cssModules = [
  "www/styles/00-foundation.css",
  "www/styles/10-components.css",
  "www/styles/20-utilities.css"
];
const strictDirective = '      "use strict";\n';
const appParts = appModules.map(file => fs.readFileSync(path.join(root,file),"utf8"));
if (!appParts.every(source => source.startsWith(strictDirective))) {
  throw new Error("Every classic app module must begin with the original strict-mode directive.");
}
const appBundle = appParts.map((source,index) => index === 0 ? source : source.slice(strictDirective.length)).join("");
const cssBundle = cssModules.map(file => fs.readFileSync(path.join(root,file),"utf8")).join("");
fs.writeFileSync(path.join(root,"www/app.js"),appBundle);
fs.writeFileSync(path.join(root,"www/styles.css"),cssBundle);
console.log("✓ Rebuilt compatibility bundles from ordered browser modules (" +
  Buffer.byteLength(appBundle) + " JS bytes; " + Buffer.byteLength(cssBundle) + " CSS bytes).");
