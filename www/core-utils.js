function todayStr() {
  var d = new Date();
  return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
}
function pad(n) { return String(n).padStart(2, "0"); }
function bn(n, digits) {
  digits = digits || 0;
  return n.toLocaleString("en-IN", { minimumFractionDigits: digits, maximumFractionDigits: digits })
    .replace(/[0-9]/g, function (d) { return "০১২৩৪৫৬৭৮৯"[Number(d)]; });
}
function taka(n) {
  var v = Math.round(Math.abs(n) * 100) / 100;
  return (n < 0 && v > 0 ? "−" : "") + "৳" + bn(v, v % 1 ? 2 : 0);
}
function num(n) { return bn(n, n % 1 ? 1 : 0); }
function monthLabel(month) {
  var p = month.split("-").map(Number);
  return MONTHS[p[1] - 1] + " " + String(p[0]).replace(/[0-9]/g, function (d) { return "০১২৩৪৫৬৭৮৯"[Number(d)]; });
}
function dateLabel(date) {
  var p = date.split("-").map(Number);
  return bn(p[2]) + " " + MONTHS[p[1] - 1];
}
function esc(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
  });
}
function r2(n) { return Math.round(n * 100) / 100; }
function $(id) { return document.getElementById(id); }
function memberById(id) { return S.members.find(function (m) { return m.id === id; }) || null; }
