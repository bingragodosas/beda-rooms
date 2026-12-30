import { useState, useEffect, useMemo, Fragment, useRef } from "react";
import {
  Users, Receipt, FileText, Settings as SettingsIcon, LayoutDashboard,
  Plus, Trash2, Pencil, Printer, CheckCircle2, AlertTriangle, Clock, X, Undo2, Download,
  Menu, Search, Upload, WifiOff, Smartphone, RefreshCw, LogOut, Home,
  Copy, Mail, MessageSquareText, Send, RotateCcw, ChevronDown, Camera, Trash, Wallet,
  Eye, EyeOff, KeyRound
} from "lucide-react";
import { supabase } from "./supabase.js";
import RenterDashboard from "./RenterDashboard.jsx";
import SignaturePad from "./SignaturePad.jsx";
import { uploadIdImage, deleteIdImage, useIdImageUrl } from "./idStorage.js";
import { listSignatures, saveSignature, latestSig } from "./signatures.js";

const MONTHS = ["January","February","March","April","May","June","July","August","September","October","November","December"];
const STORAGE_KEY = "rental-data";
const TAB_KEY = "rlm:last-tab";
const DEFAULT_SETTINGS = { landlordName: "", landlordAddress: "", landlordContact: "", currency: "₱", gcashNumber: "09123456789", mayaNumber: "09987654321", tin: "" };
const PAYMENT_METHODS = ["Cash", "GCash", "Maya", "Bank Transfer", "Check"];
function normalizeMethod(m) {
  const s = String(m || "").trim().toLowerCase();
  if (s === "gcash") return "GCash";
  if (s === "maya") return "Maya";
  if (s === "cash") return "Cash";
  if (s === "bank transfer" || s === "banktransfer" || s === "bank") return "Bank Transfer";
  if (s === "check" || s === "cheque") return "Check";
  return m || "Cash";
}
// Previous / archived renters: status "moved-out" (kept for income history + reference).
// Existing records without status are treated as active — nothing is lost on upgrade.
function isArchivedTenant(t) {
  if (!t) return false;
  return t.status === "moved-out" || t.status === "archived" || t.archived === true;
}
function activeTenants(list) { return (list || []).filter(t => !isArchivedTenant(t)); }
const ROOMS = ["Room 1", "Room 2", "Room 3 (with aircon)", "Room 4"];
const ID_TYPES = ["Driver's License", "Passport", "National ID (PhilSys)", "UMID", "Voter's ID", "SSS ID", "PhilHealth ID", "PRC ID", "Postal ID", "Barangay ID", "Student ID", "Company ID", "Other"];
const APP_VERSION = "1.2.0-pwa";
const INTAKE_KEY = "rlm:renter-intake-template";
const RENTER_INTAKE_TEMPLATE = `Hello! Welcome to BeDa Rooms. Please reply with your information:

1. Full Name:
2. Contact Number (09xx xxx xxxx):
3. Present Address (Barangay, City):
4. Provincial Address:
5. ID Type + ID Number:
6. Birthdate:
7. Room (Room 1 / Room 2 / Room 3 with aircon / Room 4):
8. Move-in Date:
9. Length of Stay:
10. Payment: Once a month OR Twice a month (15th & 30th):
11. No. of Occupants + Names:
12. Pets (if any):
13. Work/School + Employer Name:
14. Emergency Contact (Name / Relationship / Number):

Please also send a clear photo of 1 valid ID. Your Contact Number will be your Renter login. Thank you!`;

function loadIntakeTemplate() {
  try {
    const saved = localStorage.getItem(INTAKE_KEY);
    if (saved) return saved;
  } catch {}
  return RENTER_INTAKE_TEMPLATE;
}

function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
function pad2(n) { return String(n).padStart(2, "0"); }
function periodKey(y, m) { return `${y}-${pad2(m)}`; }
function ordinal(n) {
  n = Number(n);
  const s = ["th", "st", "nd", "rd"], v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}
function toISODate(d) { return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; }
function todayISO() { return toISODate(new Date()); }
function formatDate(iso) {
  if (!iso) return "—";
  const d = new Date(iso + "T00:00:00");
  const m = MONTHS[d.getMonth()];
  return `${m ? m.slice(0, 3) : "—"} ${d.getDate()}, ${d.getFullYear()}`;
}
function formatMoney(amount, currency) {
  const n = Number(amount) || 0;
  return `${currency}${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
function amountInWords(n) {
  const num = Math.floor(Number(n) || 0);
  if (num === 0) return "Zero";
  const ones = ["","One","Two","Three","Four","Five","Six","Seven","Eight","Nine","Ten","Eleven","Twelve","Thirteen","Fourteen","Fifteen","Sixteen","Seventeen","Eighteen","Nineteen"];
  const tens = ["","","Twenty","Thirty","Forty","Fifty","Sixty","Seventy","Eighty","Ninety"];
  function chunkToWords(c) {
    let s = "";
    if (c >= 100) { s += ones[Math.floor(c/100)] + " Hundred "; c %= 100; }
    if (c >= 20) { s += tens[Math.floor(c/10)] + " "; c %= 10; }
    if (c > 0) s += ones[c] + " ";
    return s;
  }
  let s = "";
  let x = num;
  const scales = [["",""], ["Thousand","Thousand"], ["Million","Million"], ["Billion","Billion"]];
  let i = 0;
  while (x > 0) {
    const chunk = x % 1000;
    if (chunk) s = chunkToWords(chunk) + scales[i][0] + " " + s;
    x = Math.floor(x / 1000);
    i++;
  }
  return s.trim().replace(/\s+/g," ");
}
function pesoWords(amount, currency) {
  const n = Number(amount) || 0;
  const peso = Math.floor(n);
  const cent = Math.round((n - peso)*100);
  let s = amountInWords(peso) + " Pesos";
  if (cent) s += " and " + amountInWords(cent) + " Centavos";
  return s;
}
function downloadFile(filename, content, mime) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
function csvCell(val) {
  const s = String(val ?? "");
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
function toCSV(rows) { return rows.map(r => r.map(csvCell).join(",")).join("\r\n"); }
function parsePeriodKey(key) {
  const parts = String(key).split("-");
  return { year: Number(parts[0]), month: Number(parts[1]), half: parts[2] || null };
}
function getAllPaymentHistory(tenants, payments) {
  const rows = [];
  tenants.forEach(t => {
    const tenantPayments = payments[t.id] || {};
    Object.entries(tenantPayments).forEach(([key, rec]) => {
      if (rec && rec.status === "paid") {
        const { year, month, half } = parsePeriodKey(key);
        rows.push({
          tenantId: t.id,
          tenantName: t.name,
          room: t.room || "",
          periodLabel: periodDisplayLabel(year, month, half),
          amountPaid: Number(rec.amountPaid) || 0,
          paidDate: rec.paidDate || "",
          notes: rec.notes || "",
          paymentMethod: rec.paymentMethod || null,
        });
      }
    });
  });
  rows.sort((a, b) => (b.paidDate || "").localeCompare(a.paidDate || ""));
  return rows;
}
function isSemiMonthly(tenant) { return tenant.paymentFrequency === "semimonthly"; }
function daysInMonth(year, month) { return new Date(year, month, 0).getDate(); }
function dueDateFor(tenant, year, month, half = null) {
  if (isSemiMonthly(tenant)) {
    const dim = daysInMonth(year, month);
    const day = half === "b" ? Math.min(30, dim) : Math.min(15, dim);
    return new Date(year, month - 1, day);
  }
  const day = Math.min(Number(tenant.dueDay) || 1, daysInMonth(year, month));
  return new Date(year, month - 1, day);
}
function periodKeyFor(tenant, year, month, half = null) {
  return isSemiMonthly(tenant) ? `${periodKey(year, month)}-${half}` : periodKey(year, month);
}
function addMonthsToYearMonth(y, m, delta) {
  const total = (Number(y) * 12 + (Number(m) - 1)) + (Number(delta) || 0);
  return { year: Math.floor(total / 12), month: (total % 12) + 1 };
}
function billingAheadMonths(tenant) {
  const n = Number(tenant && tenant.billingMonthsAhead) || 0;
  return Math.min(Math.max(Math.floor(n), 0), 24);
}
function tenureMonths(tenant, asOf = new Date()) {
  if (!tenant || !tenant.moveInDate) return null;
  const start = new Date(tenant.moveInDate + "T00:00:00");
  const end = tenant.moveOutDate ? new Date(tenant.moveOutDate + "T00:00:00") : asOf;
  if (isNaN(start) || isNaN(end) || end < start) return 0;
  let months = (end.getFullYear() - start.getFullYear()) * 12 + (end.getMonth() - start.getMonth());
  if (end.getDate() < start.getDate()) months--;
  return Math.max(months, 0);
}
function formatTenure(tenant) {
  const months = tenureMonths(tenant);
  if (months == null) return "—";
  const y = Math.floor(months / 12), m = months % 12;
  if (y === 0) return `${m} mo`;
  if (m === 0) return `${y} yr`;
  return `${y} yr ${m} mo`;
}
function leaseTotalMonths(tenant) {
  const ym = (Number(tenant && tenant.leaseYears) || 0) * 12 + (Number(tenant && tenant.leaseMonths) || 0);
  return ym > 0 ? ym : null;
}
function leaseLabel(tenant) {
  const total = leaseTotalMonths(tenant);
  if (!total) return "—";
  const y = Math.floor(total / 12), m = total % 12;
  if (y === 0) return `${m} month${m === 1 ? "" : "s"}`;
  if (m === 0) return `${y} year${y === 1 ? "" : "s"}`;
  return `${y} yr ${m} mo`;
}
function leaseEndDate(tenant) {
  const total = leaseTotalMonths(tenant);
  if (!total || !tenant.moveInDate) return null;
  const d = new Date(tenant.moveInDate + "T00:00:00");
  if (isNaN(d)) return null;
  return toISODate(new Date(d.getFullYear(), d.getMonth() + total, d.getDate()));
}
function getPeriodsForTenant(tenant) {
  if (!tenant.moveInDate) return [];
  const semi = isSemiMonthly(tenant);
  const start = new Date(tenant.moveInDate + "T00:00:00");
  let y = start.getFullYear(), m = start.getMonth() + 1;
  // Twice-a-month rule: billing starts on the FIRST FULL month after move-in.
  // e.g. moved in Dec 8, 2025 → first dues are Jan 15 & Jan 30 (no Dec 15 due,
  // tenant has not completed a month of stay). Same-month move-outs still
  // generate the move-in month so a short stay can be recorded.
  if (semi) {
    const mo = tenant.moveOutDate ? new Date(tenant.moveOutDate + "T00:00:00") : null;
    const sameMonthMoveOut = mo && mo.getFullYear() === y && (mo.getMonth() + 1) === m;
    if (!sameMonthMoveOut) {
      m++;
      if (m > 12) { m = 1; y++; }
    }
  }
  // End at move-out month (previous renters) so history stops, else current
  // month + billingMonthsAhead extra future months (advance billing, 0-24).
  let endY, endM;
  if (tenant.moveOutDate) {
    const mo = new Date(tenant.moveOutDate + "T00:00:00");
    endY = mo.getFullYear(); endM = mo.getMonth() + 1;
  } else {
    const now = new Date();
    const ahead = billingAheadMonths(tenant);
    const end = addMonthsToYearMonth(now.getFullYear(), now.getMonth() + 1, ahead);
    endY = end.year; endM = end.month;
  }
  const periods = [];
  let guard = 0;
  const pushMonth = (yy, mm) => {
    if (isSemiMonthly(tenant)) {
      periods.push({ year: yy, month: mm, half: "a", key: periodKeyFor(tenant, yy, mm, "a") });
      periods.push({ year: yy, month: mm, half: "b", key: periodKeyFor(tenant, yy, mm, "b") });
    } else {
      periods.push({ year: yy, month: mm, half: null, key: periodKeyFor(tenant, yy, mm, null) });
    }
  };
  if (y > endY || (y === endY && m > endM)) {
    pushMonth(y, m);
    return periods;
  }
  while ((y < endY || (y === endY && m <= endM)) && guard < 600) {
    pushMonth(y, m);
    m++;
    if (m > 12) { m = 1; y++; }
    guard++;
  }
  return periods.reverse();
}
function recurringTotal(tenant) {
  return (tenant.additionalFees || []).reduce((s, f) => s + (Number(f.amount) || 0), 0);
}
function meterChargeId(submeterId) { return `meter:${submeterId}`; }
function computeMeterAmount(previous, current, rate) {
  const prev = Number(previous) || 0;
  const curr = Number(current) || 0;
  const consumption = Math.max(curr - prev, 0);
  const amount = consumption * (Number(rate) || 0);
  return { consumption, amount };
}
function meterChargeLabel(submeter, previous, current, consumption) {
  const unit = submeter.unit ? ` ${submeter.unit}` : "";
  return `${submeter.label} (${previous} → ${current}${unit}, ${consumption}${unit} used)`;
}
function getPreviousMeterReading(tenant, payments, submeterId, periodKeyVal) {
  const ascPeriods = getPeriodsForTenant(tenant).slice().reverse();
  const idx = ascPeriods.findIndex(p => p.key === periodKeyVal);
  if (idx <= 0) return 0;
  const tenantPayments = payments[tenant.id] || {};
  for (let i = idx - 1; i >= 0; i--) {
    const rec = tenantPayments[ascPeriods[i].key];
    const mr = rec && rec.meterReadings && rec.meterReadings[submeterId];
    if (mr && mr.current !== undefined && mr.current !== null && mr.current !== "") {
      return Number(mr.current) || 0;
    }
  }
  return 0;
}
const DEPOSIT_TYPES = {
  none: "None",
  advance: "1 month advance (no deposit)",
  deposit: "1 month deposit (no advance)",
  both: "1 month advance + 1 month deposit",
  custom: "Custom arrangement",
};
function depositSummary(tenant, currency) {
  const type = tenant.depositType || "none";
  if (type === "none") return "—";
  if (type === "custom") return tenant.depositNotes ? tenant.depositNotes : "Custom";
  const parts = [];
  if (type === "advance" || type === "both") parts.push(`Advance ${formatMoney(tenant.advanceAmount, currency)}`);
  if (type === "deposit" || type === "both") parts.push(`Deposit ${formatMoney(tenant.depositAmount, currency)}`);
  return parts.join(" + ");
}
// --- Move-in advance/deposit receipts (issuable any time, e.g. before the first due date) ---
// Stored on the tenant record: tenant.advanceReceipt / tenant.depositReceipt
// Shape: { amount: number, date: "YYYY-MM-DD", method: "Cash"|"GCash"|"Bank Transfer"|"Check", orNo: "" }
const MOVEIN_KINDS = {
  advance: { label: "1 Month Advance", short: "ADV", blurb: "Non-refundable but consumable — applied as payment for the last month of stay." },
  deposit: { label: "1 Month Security Deposit", short: "DEP", blurb: "Non-refundable in cash but consumable — applied to final dues, charges, damages and cleaning fee on move-out." },
};
function moveinKindsFor(tenant) {
  const t = tenant?.depositType || "none";
  if (t === "advance") return ["advance"];
  if (t === "deposit") return ["deposit"];
  if (t === "both" || t === "custom") return ["advance", "deposit"];
  return [];
}
function moveinConfiguredAmount(tenant, kind) {
  if (kind === "advance") return Number(tenant?.advanceAmount) || Number(tenant?.monthlyRent) || 0;
  return Number(tenant?.depositAmount) || Number(tenant?.monthlyRent) || 0;
}
function moveinReceipt(tenant, kind) {
  const r = kind === "advance" ? tenant?.advanceReceipt : tenant?.depositReceipt;
  return r && r.amount > 0 && r.date ? r : null;
}
function moveinReceiptSummary(tenant, kind, currency) {
  const r = moveinReceipt(tenant, kind);
  if (!r) return "Not yet received";
  return `Received ${formatMoney(r.amount, currency)} on ${formatDate(r.date)}${r.method ? ` via ${r.method}` : ""}${r.orNo ? ` (${r.orNo})` : ""}`;
}
function halfLabel(half) { return half === "a" ? "15th" : half === "b" ? "30th" : ""; }
// Stable stringify (sorted keys) for comparing snapshots regardless of key order
function stableStringify(o) {
  if (Array.isArray(o)) return `[${o.map(stableStringify).join(",")}]`;
  if (o && typeof o === "object") return `{${Object.keys(o).sort().map(k => JSON.stringify(k) + ":" + stableStringify(o[k])).join(",")}}`;
  const s = JSON.stringify(o);
  return s === undefined ? "null" : s;
}
// Merge cloud + local snapshots so neither side destroys the other on load.
// Tenants: union by id (local wins conflicts — it's the device just used).
// Payments: union by tenant+period (a Paid record always wins). Settings: merged.
function mergeRentalData(cloud, local) {
  const c = cloud && typeof cloud === "object" ? cloud : null;
  const l = local && typeof local === "object" ? local : null;
  if (!c) return l;
  if (!l) return c;
  const map = new Map();
  (c.tenants || []).forEach(t => { if (t && t.id) map.set(t.id, t); });
  (l.tenants || []).forEach(t => { if (t && t.id) map.set(t.id, t); });
  const pay = {};
  const tids = new Set([...Object.keys(c.payments || {}), ...Object.keys(l.payments || {})]);
  tids.forEach(tid => {
    const cp = (c.payments || {})[tid] || {};
    const lp = (l.payments || {})[tid] || {};
    const keys = new Set([...Object.keys(cp), ...Object.keys(lp)]);
    const m = {};
    keys.forEach(k => {
      const a = cp[k], b = lp[k];
      if (!a) m[k] = b;
      else if (!b) m[k] = a;
      else if (b && b.status === "paid" && a.status !== "paid") m[k] = b;
      else if (a && a.status === "paid" && b.status !== "paid") m[k] = a;
      else m[k] = b;
    });
    if (Object.keys(m).length) pay[tid] = m;
  });
  // Settings: the device just used (local) wins — cloud only fills in keys
  // that are blank locally. (Previously cloud overwrote local, wiping
  // just-saved landlord details whenever the cloud row was stale.)
  const settings = { ...(c.settings || {}), ...(l.settings || {}) };
  Object.entries(c.settings || {}).forEach(([k, v]) => {
    if ((settings[k] === "" || settings[k] === undefined || settings[k] === null) && v !== "" && v !== undefined && v !== null) settings[k] = v;
  });
  return { tenants: [...map.values()], payments: pay, settings };
}
const LATE_RATE_PER_DAY = 0.01; // 1% per day overdue (monthly schedule only)
// Full calendar days past the due date (due date itself = 0). Time-of-day ignored.
function daysOverdue(dueDate, asOf = new Date()) {
  const d = new Date(dueDate.getFullYear(), dueDate.getMonth(), dueDate.getDate());
  const a = new Date(asOf.getFullYear(), asOf.getMonth(), asOf.getDate());
  return Math.max(Math.floor((a - d) / 86400000), 0);
}
function lateInterestFor(subtotal, dueDate, asOf, semi) {
  if (semi) return { daysLate: 0, interest: 0 };
  const daysLate = daysOverdue(dueDate, asOf);
  return { daysLate, interest: daysLate > 0 ? subtotal * LATE_RATE_PER_DAY * daysLate : 0 };
}
function periodDisplayLabel(year, month, half) {
  return half ? `${MONTHS[month - 1]} ${year} (${halfLabel(half)})` : `${MONTHS[month - 1]} ${year}`;
}
function getPeriodInfo(tenant, payments, year, month, half = null) {
  const semi = isSemiMonthly(tenant);
  const key = periodKeyFor(tenant, year, month, half);
  const rec = (payments[tenant.id] || {})[key];
  const dueDate = dueDateFor(tenant, year, month, half);
  const baseFull = Number(tenant.monthlyRent) || 0;
  const recFull = recurringTotal(tenant);
  const base = semi ? baseFull / 2 : baseFull;
  const recTotal = semi ? recFull / 2 : recFull;
  const recurringFees = semi
    ? (tenant.additionalFees || []).map(f => ({ ...f, amount: (Number(f.amount) || 0) / 2 }))
    : (tenant.additionalFees || []);
  const charges = (rec && rec.charges) || [];
  const chargesTotal = charges.reduce((s, c) => s + (Number(c.amount) || 0), 0);
  const subtotal = base + recTotal + chargesTotal;
  const notes = (rec && rec.notes) || "";
  if (rec && rec.status === "paid") {
    const interest = Number(rec.interestApplied) || 0;
    const daysLate = Number(rec.daysLate) || 0;
    return { key, half, semi, dueDate, base, recurringFees, charges, chargesTotal, recTotal, subtotal, interest, daysLate, total: subtotal + interest, status: "paid", amountPaid: Number(rec.amountPaid) || 0, paidDate: rec.paidDate, notes, paymentMethod: rec.paymentMethod || null };
  }
  const { daysLate, interest } = lateInterestFor(subtotal, dueDate, new Date(), semi);
  const isLate = daysLate > 0;
  return { key, half, semi, dueDate, base, recurringFees, charges, chargesTotal, recTotal, subtotal, interest, daysLate, total: subtotal + interest, status: isLate ? "overdue" : "due", amountPaid: 0, paidDate: null, notes, paymentMethod: null };
}

// hooks
function useOnline() {
  const [online, setOnline] = useState(typeof navigator !== "undefined" ? navigator.onLine : true);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); };
  }, []);
  return online;
}
function usePWA() {
  const [deferred, setDeferred] = useState(null);
  const [canInstall, setCanInstall] = useState(false);
  const [isStandalone, setIsStandalone] = useState(false);
  useEffect(() => {
    const mql = window.matchMedia("(display-mode: standalone)");
    const check = () => setIsStandalone(mql.matches || window.navigator.standalone);
    check();
    mql.addEventListener?.("change", check);
    const handler = (e) => { e.preventDefault(); setDeferred(e); setCanInstall(true); };
    window.addEventListener("beforeinstallprompt", handler);
    window.addEventListener("appinstalled", () => { setCanInstall(false); setDeferred(null); });
    return () => { window.removeEventListener("beforeinstallprompt", handler); mql.removeEventListener?.("change", check); };
  }, []);
  const prompt = async () => {
    if (!deferred) return false;
    deferred.prompt();
    const { outcome } = await deferred.userChoice;
    setDeferred(null); setCanInstall(false);
    return outcome === "accepted";
  };
  return { canInstall, isStandalone, prompt };
}
function useSWUpdate() {
  const [needRefresh, setNeedRefresh] = useState(false);
  const [offlineReady, setOfflineReady] = useState(false);
  const updateSWRef = useRef(null);
  useEffect(() => {
    let unsub = null;
    (async () => {
      try {
        const mod = await import("virtual:pwa-register");
        const registerSW = mod.registerSW;
        unsub = registerSW({
          onNeedRefresh() { setNeedRefresh(true); },
          onOfflineReady() { setOfflineReady(true); },
          onRegisteredSW(_, r) {
            updateSWRef.current = r?.update || null;
            if (r) setInterval(() => r.update(), 60*60*1000);
          }
        });
      } catch {
        // not in PWA context (dev)
      }
    })();
    return () => { if (typeof unsub === "function") unsub(); };
  }, []);
  const reload = async () => {
    try {
      // prompt mode: need to update SW before reload, else stale cache
      const mod = await import("virtual:pwa-register");
      // if update available, activate it
      if (updateSWRef.current) await updateSWRef.current();
    } catch {}
    window.location.reload();
  };
  const forceUpdate = async () => {
    try {
      if (updateSWRef.current) await updateSWRef.current(true);
    } catch {}
    window.location.reload();
  };
  return { needRefresh, offlineReady, reload, forceUpdate, dismiss: () => { setNeedRefresh(false); setOfflineReady(false); } };
}

const ADMIN_EMAIL = "bedarooms@gmail.com";
const ADMIN_KEY = "rlm:admin-auth";
const RENTER_KEY = "rlm:renter-auth";
function phoneToEmail(phone){ const d=String(phone).replace(/\D/g,""); return `r${d}@renter.beda-rooms.local`; }
function isAdminSession(s){ return s?.user?.email===ADMIN_EMAIL || s?.user?.id==="admin-local"; }
function isRenterAccount(user) {
  if (!user) return false;
  if (user.id === "renter-local") return true;
  if (user.user_metadata?.role === "renter") return true;
  // legacy phone-based accounts: r{digits}@renter.beda-rooms.local
  return String(user.email || "").endsWith("@renter.beda-rooms.local");
}
function isRenterSession(s){ return isRenterAccount(s?.user); }
// Real Supabase session (syncs to cloud) vs hardcoded offline gates (localStorage only)
function isLocalOnlySession(s){
  const id = s?.user?.id;
  return id === "admin-local" || id === "renter-local";
}
function isCloudSession(s){ return !!s?.user && !isLocalOnlySession(s); }

function useSupabaseAuth() {
  const [session, setSession] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const cloudEnabled = typeof window !== "undefined" && window.storage?.isCloudEnabled;
  useEffect(() => {
    if (!cloudEnabled) { setAuthLoading(false); return; }
    let mounted = true;
    // Supabase session is the single source of truth — there is no offline admin
    // bypass anymore, so every admin login syncs tenants/photos to the backend.
    // A stale renter gate from an old offline login is honored as Local mode only.
    const localRenter = (()=>{ try{ return JSON.parse(localStorage.getItem(RENTER_KEY)||"null"); }catch{return null}})();
    window.storage.getSession().then(s => {
      if (!mounted) return;
      if (s) {
        if (s.user?.user_metadata?.phone && !s.user.phone) s.user.phone = s.user.user_metadata.phone;
        setSession(s);
      } else if (localRenter?.phone || localRenter?.email) {
        const em = localRenter.email || (localRenter.phone ? phoneToEmail(localRenter.phone) : "");
        setSession({ user: { email: em, id: "renter-local", phone: localRenter.phone || "", user_metadata: { role: "renter", phone: localRenter.phone || "" } } });
      } else {
        // stale admin gate from the old offline bypass grants nothing — clear it
        try { localStorage.removeItem(ADMIN_KEY); } catch {}
        setSession(null);
      }
      setAuthLoading(false);
    });
    const unsub = window.storage.onAuthStateChange((s) => {
      if (!mounted) return;
      if (s?.user?.user_metadata?.phone && !s.user.phone) s.user.phone = s.user.user_metadata.phone;
      if (s) {
        setSession(s);
      } else {
        try { localStorage.removeItem(RENTER_KEY); } catch {}
        setSession(null);
      }
    });
    return () => { mounted = false; unsub?.(); };
  }, [cloudEnabled]);
  const clearAdmin = async () => {
    try{
      // Sign out = remove login gates + Supabase tokens only.
      // NEVER wipe tenant data (rlm:user:/rlm:shared:) here — unsynced records must survive logout.
      localStorage.removeItem(ADMIN_KEY);
      localStorage.removeItem(RENTER_KEY);
      localStorage.removeItem(TAB_KEY);
      localStorage.removeItem("rlm:renter-creds");
      Object.keys(localStorage).forEach(k=>{ if(k.startsWith("sb-")) localStorage.removeItem(k); });
      sessionStorage.clear();
    }catch{}
    setSession(null);
  };
  return { session, authLoading, cloudEnabled, clearAdmin };
}

function AuthPanel({ session, showToast }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mode, setMode] = useState("signin");
  const [busy, setBusy] = useState(false);
  if (!window.storage?.isCloudEnabled) {
    return (
      <div style={{ background:"#FFF8E1", border:"1px dashed #C9C3B0", borderRadius:6, padding:12, marginBottom:16, fontSize:13 }}>
        <strong>Cloud sync disabled</strong> — set <code>VITE_SUPABASE_URL</code> + <code>VITE_SUPABASE_ANON_KEY</code> in <code>.env</code> (copy from <code>.env.example</code>), run <code>supabase/schema.sql</code> in Supabase SQL Editor, then restart dev. Data stays in this browser only.
      </div>
    );
  }
  if (session?.user) {
    // Hardcoded offline gates (admin-local / renter-local) have NO Supabase JWT —
    // nothing syncs. Never show them as "synced".
    if (isLocalOnlySession(session)) {
      return (
        <div style={{ background:"#FFF3CD", border:"1px solid #FFE69C", borderRadius:6, padding:12, marginBottom:16, fontSize:13, display:"flex", justifyContent:"space-between", alignItems:"center", flexWrap:"wrap", gap:8 }}>
          <span><strong>Local mode — NOT synced to Supabase</strong>. Sign out and sign in with your Supabase account to sync tenants, payments &amp; ID photos to the cloud.</span>
          <button type="button" className="rlm-btn rlm-btn-ghost" style={{ padding:"6px 10px" }} onClick={async()=>{
            try { localStorage.removeItem(ADMIN_KEY); localStorage.removeItem(RENTER_KEY); } catch {}
            try { await window.storage.signOut(); } catch {}
            try { showToast("Signed out"); } catch {}
            setTimeout(()=>window.location.reload(), 150);
          }}><LogOut size={14}/> Sign out</button>
        </div>
      );
    }
    // Synced state stays quiet — warnings only (local-mode banner above).
    // Sign out lives in the sidebar.
    return null;
  }
  const submit = async () => {
    if (!email || !password) { showToast("Enter email + password"); return; }
    setBusy(true);
    try {
      if (mode === "signup") {
        await window.storage.signUp(email, password);
        showToast("Check email to confirm, then sign in");
      } else {
        await window.storage.signIn(email, password);
        showToast("Signed in — syncing…");
      }
    } catch (e) { showToast(e.message || "Auth failed"); }
    finally { setBusy(false); }
  };
  return (
    <div style={{ background:"white", border:"1px solid var(--line)", borderRadius:6, padding:14, marginBottom:16 }}>
      <div style={{ fontWeight:600, marginBottom:8 }}>Cloud sync (Supabase) — sign in to sync across devices</div>
      <div style={{ display:"flex", gap:8, flexWrap:"wrap", marginBottom:8 }}>
        <input className="rlm-input" style={{ flex:"1 1 180px" }} placeholder="email" value={email} onChange={e=>setEmail(e.target.value)} />
        <input className="rlm-input" style={{ flex:"1 1 140px" }} type="password" placeholder="password (≥6 chars)" value={password} onChange={e=>setPassword(e.target.value)} />
      </div>
      <div style={{ display:"flex", gap:8 }}>
        <button className="rlm-btn rlm-btn-primary" disabled={busy} onClick={submit}>{busy ? "…" : mode==="signup" ? "Sign up" : "Sign in"}</button>
        <button className="rlm-btn rlm-btn-ghost" onClick={()=>setMode(mode==="signup"?"signin":"signup")}>{mode==="signup"?"Have account? Sign in":"Need account? Sign up"}</button>
      </div>
      <div style={{ fontSize:11, color:"#5b6663", marginTop:8 }}>Data syncs to <code>rental_data</code> table (RLS per user). Offline still works — localStorage is mirrored.</div>
    </div>
  );
}

// Shown when the user opened a Supabase password-recovery email link.
// Supabase fires a PASSWORD_RECOVERY auth event (and the URL carries
// ?type=recovery / #access_token). Supabase-only — no Twilio needed.
function isRecoveryUrl() {
  try {
    const h = String(window.location.hash || "");
    const q = String(window.location.search || "");
    return h.includes("type=recovery") || q.includes("type=recovery") || (h.includes("access_token") && h.includes("recovery"));
  } catch { return false; }
}
function RecoveryScreen({ showToast }) {
  const [pw1, setPw1] = useState("");
  const [pw2, setPw2] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const submit = async (e) => {
    e?.preventDefault();
    if (pw1.length < 6) { setMsg("Password must be at least 6 characters."); return; }
    if (pw1 !== pw2) { setMsg("Passwords do not match."); return; }
    setBusy(true); setMsg("");
    try {
      await window.storage.updatePassword(pw1);
      setMsg("Password updated — redirecting to sign in…");
      try { showToast("Password updated — sign in with your new password"); } catch {}
      try { await window.storage.signOut(); } catch {}
      setTimeout(() => {
        try { window.history.replaceState(null, "", window.location.pathname); } catch {}
        window.location.reload();
      }, 900);
    } catch (err) {
      const low = String(err.message || "").toLowerCase();
      if (low.includes("expired") || low.includes("invalid")) setMsg("This reset link expired or was already used — request a new one from the login screen → Forgot password → Email.");
      else setMsg(err.message || "Could not update password.");
    } finally { setBusy(false); }
  };
  return (
    <div className="rlm-login-screen">
      <div className="rlm-login-card" style={{ maxWidth: 460, gridTemplateColumns: "1fr" }}>
        <div className="rlm-login-form">
          <div style={{ fontFamily: "var(--font-display)", fontSize: 22, fontWeight: 700, color: "#1B2A28" }}>Set a new password</div>
          <div style={{ fontSize: 13, color: "#5b6663", marginBottom: 12 }}>You opened the reset link from your email. Enter a new password below (Supabase only — no SMS needed).</div>
          <form onSubmit={submit}>
            <div className="rlm-field"><label className="rlm-label">New password (≥6 chars)</label>
              <div className="rlm-pass-wrap">
                <input className="rlm-input" type={show ? "text" : "password"} value={pw1} onChange={e=>setPw1(e.target.value)} placeholder="New password" autoComplete="new-password" />
                <button type="button" className="rlm-eye-btn" tabIndex={-1} onClick={()=>setShow(v=>!v)}>{show ? <EyeOff size={18}/> : <Eye size={18}/>}</button>
              </div>
            </div>
            <div className="rlm-field"><label className="rlm-label">Confirm new password</label><input className="rlm-input" type={show ? "text" : "password"} value={pw2} onChange={e=>setPw2(e.target.value)} placeholder="Repeat new password" autoComplete="new-password" /></div>
            {msg && <div style={{ background: "#FAF8F3", border: "1px solid var(--line)", padding: "8px 10px", borderRadius: 6, fontSize: 12, marginBottom: 10 }}>{msg}</div>}
            <button type="submit" className="rlm-btn rlm-btn-primary" style={{ width: "100%", justifyContent: "center", padding: 10 }} disabled={busy}>{busy ? "Saving…" : "Save new password"}</button>
          </form>
        </div>
      </div>
    </div>
  );
}

function LoginGate({ session, showToast, saveTenant, tenants = [] }) {
  const [tab, setTab] = useState("admin"); // admin | renter
  const [email, setEmail] = useState(ADMIN_EMAIL);
  const [password, setPassword] = useState("");
  const [renterEmail, setRenterEmail] = useState("");
  const [renterId, setRenterId] = useState(""); // sign-in identifier: email OR phone
  const [phone, setPhone] = useState("");
  const [renterPass, setRenterPass] = useState("");
  const [mode, setMode] = useState("signin");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [showAdminPass, setShowAdminPass] = useState(false);
  const [showRenterPass, setShowRenterPass] = useState(false);
  // Forgot-password panel (email link + PH SMS code)
  const [showReset, setShowReset] = useState(false);
  const [resetTab, setResetTab] = useState("email"); // email | phone
  const [resetEmail, setResetEmail] = useState("");
  const [resetPhone, setResetPhone] = useState("");
  const [otpSentTo, setOtpSentTo] = useState("");
  const [otp, setOtp] = useState("");
  const [newPass, setNewPass] = useState("");
  const [showNewPass, setShowNewPass] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  const [resetMsg, setResetMsg] = useState("");
  const cloudEnabled = window.storage?.isCloudEnabled;

  const submitAdmin = async (e) => {
    e?.preventDefault();
    const eTrim = String(email).trim().toLowerCase();
    const pTrim = String(password).trim();
    if (!eTrim || !pTrim) { setError("Enter email and password"); return; }
    // Supabase-first: admin ALWAYS signs in with Supabase so tenants/photos save
    // to the backend. There is no offline admin password anymore.
    if (!cloudEnabled || !supabase) { setError("Supabase not connected — set VITE_SUPABASE_URL + VITE_SUPABASE_ANON_KEY in .env, then restart (npm run dev)."); return; }
    // normalize for Supabase (case-insensitive email)
    const normalizedEmail = String(email).trim().toLowerCase();
    if (password.length < 6) { setError("Password must be at least 6 characters"); return; }
    setBusy(true); setError("");
    const isNetworkError = (msg) => {
      const low = String(msg||"").toLowerCase();
      return low.includes("failed to fetch") || low.includes("fetch") || low.includes("network") || low.includes("load failed");
    };
    const isKeyError = (msg) => {
      const low = String(msg||"").toLowerCase();
      return low.includes("invalid api key") || low.includes("api key");
    };
    try {
      if (mode === "signup") {
        await window.storage.signUp(normalizedEmail, password);
        showToast("Account created — check email to confirm, then sign in (or disable Confirm email in Supabase Auth → Configuration → Email)");
        setMode("signin");
      } else {
        await window.storage.signIn(normalizedEmail, password);
        try { localStorage.setItem(ADMIN_KEY, normalizedEmail); } catch {}
        showToast("Welcome back — loading your data…");
        window.location.reload();
        return;
      }
    } catch (err) {
      const m = (err.message||"").toLowerCase();
      const raw = err.message || "Auth failed";
      if (isNetworkError(raw)) setError("Failed to fetch — cannot reach Supabase. VITE_SUPABASE_URL is " + (import.meta.env.VITE_SUPABASE_URL || "missing") + ". Copy correct URL + anon key from Dashboard → Settings → API, then restart dev server (npm run dev).");
      else if (isKeyError(raw)) setError("Invalid API key — .env URL/key mismatch. Copy BOTH Project URL and anon public key from Dashboard → Settings → API, paste into .env, then restart dev server.");
      else if (m.includes("email not confirmed")) setError("Email not confirmed — this account was created while Confirm email was ON. Either click the confirmation link in your inbox, or in Supabase Dashboard → Auth → Users → open bedarooms@gmail.com → Confirm email, then sign in again. (Turning Confirm email OFF later does NOT auto-confirm existing users.)");
      else if (m.includes("invalid login") || m.includes("invalid credentials")) setError("Invalid email or password for THIS Supabase project (" + (import.meta.env.VITE_SUPABASE_URL || "URL missing") + "). Causes: (1) wrong password, (2) account was created on a DIFFERENT project, (3) account not confirmed yet. Fix: Dashboard → Auth → Users → check bedarooms@gmail.com exists + Confirmed. If missing, use Sign up. If you forgot the password, use Forgot password below.");
      else if (m.includes("user already registered") || m.includes("already registered")) { setError("This email already has an account — switch to Sign in. If the password fails, use Forgot password below or reset it in Dashboard → Auth → Users."); }
      else setError(raw);
    }
    finally { setBusy(false); }
  };
  const submitRenter = async (e) => {
    e?.preventDefault();
    const pPass = String(renterPass).trim();
    if (pPass.length < 6) { setError("Password must be at least 6 characters"); return; }
    // Sign-in accepts email OR phone. Sign-up needs both (must match the tenant record admin saved).
    let rEmail = "";
    let p = "";
    if (mode === "signup") {
      rEmail = String(renterEmail).trim().toLowerCase();
      p = String(phone).replace(/\D/g,"");
      if (!rEmail || !rEmail.includes("@")) { setError("Enter your email address"); return; }
      if (p.length < 10) { setError("Enter your phone number (10-11 digits) — it must match the Contact number admin saved for you"); return; }
    } else {
      const idRaw = String(renterId).trim();
      if (!idRaw) { setError("Enter your email or phone number"); return; }
      if (idRaw.includes("@")) {
        rEmail = idRaw.toLowerCase();
        // link phone from the tenant record admin saved (match by login email)
        const linked = tenants.find(t => String(t.email || "").trim().toLowerCase() === rEmail);
        p = linked ? String(linked.contact || "").replace(/\D/g,"") : "";
      } else {
        p = idRaw.replace(/\D/g,"");
        if (p.length < 10) { setError("Enter a valid email address or phone number"); return; }
        rEmail = phoneToEmail(p); // legacy phone-based account
        const linked = tenants.find(t => {
          const c = String(t.contact || "").replace(/\D/g,"");
          return c && (c === p || c.slice(-10) === p.slice(-10));
        });
        if (linked && linked.email) rEmail = String(linked.email).trim().toLowerCase();
      }
    }
    setBusy(true); setError("");
    const isNetworkError = (msg) => {
      const low = String(msg||"").toLowerCase();
      return low.includes("failed to fetch") || low.includes("fetch") || low.includes("network") || low.includes("load failed") || low.includes("unable to");
    };
    const isKeyError = (msg) => {
      const low = String(msg||"").toLowerCase();
      return low.includes("invalid api key") || low.includes("api key");
    };
    // local creds fallback for offline / misconfigured Supabase (demo only)
    const credKey = "rlm:renter-creds";
    const getLocalCreds = () => { try { return JSON.parse(localStorage.getItem(credKey)||"{}"); } catch { return {}; } };
    const setLocalCred = (email, pass, phoneDigits = "") => {
      try {
        const m = getLocalCreds();
        m[email] = { pass, phone: phoneDigits };
        localStorage.setItem(credKey, JSON.stringify(m));
      } catch {}
    };
    const getLocalRec = (email) => {
      const m = getLocalCreds();
      const v = m[email];
      if (!v) return null;
      if (typeof v === "string") return { pass: v, phone: "" }; // legacy shape
      return { pass: v.pass || "", phone: v.phone || "" };
    };
    const checkLocalCred = (email, pass) => {
      const rec = getLocalRec(email);
      return !!rec && rec.pass === pass;
    };
    // tenant record admin saved (match by login email and/or contact phone)
    const findTenantRecord = (emailAddr, phoneDigits) => tenants.find(t => {
      const em = String(t.email || "").trim().toLowerCase();
      const c = String(t.contact || "").replace(/\D/g,"");
      const emailOk = emailAddr && em && em === emailAddr;
      const phoneOk = phoneDigits && c && (c === phoneDigits || c.slice(-10) === phoneDigits.slice(-10));
      return emailOk || phoneOk;
    }) || null;
    try {
      if (mode === "signup") {
        // email + phone must match the tenant record admin saved (prevents orphan accounts)
        const matched = findTenantRecord(rEmail, p);
        if (tenants.length > 0 && !matched) {
          setError("No tenant record found with this email/phone — ask admin to save your email and phone under your tenant account first, then create your login.");
          setBusy(false);
          return;
        }
        let cloudOk = false;
        let cloudErr = null;
        if (cloudEnabled && supabase) {
          try {
            const { error } = await supabase.auth.signUp({ email: rEmail, password: pPass, options: { data: { phone: p, role: "renter" } } });
            if (error) throw error;
            cloudOk = true;
          } catch (err) { cloudErr = err; }
        } else {
          try { await window.storage.signUp(rEmail, pPass); cloudOk = true; } catch (err) { cloudErr = err; }
        }
        if (cloudOk) {
          showToast("Renter account created — you can now sign in with your email or phone");
          // store local copy for offline fallback too
          setLocalCred(rEmail, pPass, p);
          try { localStorage.setItem(RENTER_KEY, JSON.stringify({ email: rEmail, phone: p })); } catch {}
          // link the login email onto the tenant record if admin only saved the phone
          if (matched && !matched.email && saveTenant) {
            try { await saveTenant({ ...matched, email: rEmail }, { silent: true }); } catch {}
          }
          setMode("signin");
          setRenterId(rEmail);
          setRenterEmail("");
          setPhone("");
          setRenterPass("");
          return;
        }
        // cloud failed — check if it's network/key error → fallback to local offline account
        const msg = cloudErr?.message || "";
        if (isNetworkError(msg) || isKeyError(msg)) {
          // create local offline renter account so login still works for demo/offline
          setLocalCred(rEmail, pPass, p);
          try { localStorage.setItem(RENTER_KEY, JSON.stringify({ email: rEmail, phone: p })); } catch {}
          showToast("Renter account created locally (Supabase offline: " + (isKeyError(msg) ? "Invalid API key — fix .env anon key" : "Failed to fetch") + "). You can sign in now — data will sync when Supabase is fixed. Fix: copy correct anon key from Dashboard → Settings → API.");
          setMode("signin");
          setRenterId(rEmail);
          return;
        }
        if (String(msg).toLowerCase().includes("user already registered") || String(msg).toLowerCase().includes("already registered") || String(msg).toLowerCase().includes("already exists")) {
          setError("This email already has an account — tap 'Have an account? Sign in' and enter your password. If you forgot your password, ask admin to reset it in Supabase Dashboard → Auth → Users.");
          return;
        }
        if (String(msg).toLowerCase().includes("email not confirmed")) {
          setError("Email not confirmed — run supabase/schema.sql fix + disable Confirm email in Dashboard → Auth → Providers -> Email, or ask admin to confirm your renter email in Dashboard → Users.");
          return;
        }
        throw cloudErr;
      } else {
        // signin with email or phone
        let cloudOk = false;
        let cloudErr = null;
        let metaPhone = "";
        if (cloudEnabled && supabase) {
          try {
            const { data, error } = await supabase.auth.signInWithPassword({ email: rEmail, password: pPass });
            if (error) throw error;
            metaPhone = String(data?.user?.user_metadata?.phone || "").replace(/\D/g,"");
            cloudOk = true;
          } catch (err) { cloudErr = err; }
        } else {
          try { await window.storage.signIn(rEmail, pPass); cloudOk = true; } catch (err) { cloudErr = err; }
        }
        const localRec = getLocalRec(rEmail);
        const tenantRec = findTenantRecord(rEmail, p);
        const tenantPhone = tenantRec ? String(tenantRec.contact || "").replace(/\D/g,"") : "";
        const resolvedPhone = metaPhone || tenantPhone || localRec?.phone || p;
        if (cloudOk) {
          try {
            localStorage.removeItem(ADMIN_KEY);
            localStorage.setItem(RENTER_KEY, JSON.stringify({ email: rEmail, phone: resolvedPhone }));
          } catch {}
          setLocalCred(rEmail, pPass, resolvedPhone);
          // link the login email onto the tenant record if admin only saved the phone
          if (tenantRec && !tenantRec.email && saveTenant) {
            try { await saveTenant({ ...tenantRec, email: rEmail }, { silent: true }); } catch {}
          }
          showToast(resolvedPhone ? "Welcome back — loading your rental…" : "Signed in — ask admin to save your phone under your tenant record to see your rental.");
          window.location.reload();
          return;
        }
        const msg = cloudErr?.message || "";
        // offline fallback: check local creds
        if ((isNetworkError(msg) || isKeyError(msg) || String(msg).toLowerCase().includes("invalid login")) && checkLocalCred(rEmail, pPass)) {
          const offPhone = localRec?.phone || tenantPhone || p;
          if (!offPhone) {
            setError("Signed in offline, but no phone is linked — go online once so your rental record can be linked, or ask admin to save your phone under your tenant account.");
            return;
          }
          try {
            localStorage.removeItem(ADMIN_KEY);
            localStorage.setItem(RENTER_KEY, JSON.stringify({ email: rEmail, phone: offPhone }));
          } catch {}
          showToast("Signed in locally (Supabase " + (isKeyError(msg) ? "Invalid API key — fix .env" : "offline") + ") — your rental data is from local cache. Fix Supabase for cloud sync.");
          window.location.reload();
          return;
        }
        // also allow offline signin even if no local cred yet but identifier matches a tenant record (demo convenience)
        if ((isNetworkError(msg) || isKeyError(msg)) && tenantRec && tenantPhone) {
          try {
            localStorage.removeItem(ADMIN_KEY);
            localStorage.setItem(RENTER_KEY, JSON.stringify({ email: rEmail, phone: tenantPhone }));
          } catch {}
          showToast("Signed in locally (Supabase offline). Fix .env anon key + restart dev for cloud sync.");
          window.location.reload();
          return;
        }
        if (String(msg).toLowerCase().includes("email not confirmed")) {
          setError("Email not confirmed — disable Confirm email in Dashboard → Auth → Configuration → Email, or manually confirm the user in Dashboard → Auth → Users. Then try sign in again.");
          return;
        }
        if (String(msg).toLowerCase().includes("invalid login") || String(msg).toLowerCase().includes("invalid credentials")) {
          setError("Invalid email/phone or password — check the email or phone admin saved for you and try again. New renter? Tap 'New renter? Create account'. If you just created the account, wait for email confirmation or disable it in Supabase.");
          return;
        }
        throw cloudErr;
      }
    } catch (err) {
        const msg = err.message || "";
        const low = msg.toLowerCase();
        if (low.includes("failed to fetch") || low.includes("fetch") || low.includes("network")) {
          setError("Failed to fetch — cannot reach Supabase. 1) Check VITE_SUPABASE_URL in .env matches Dashboard → Project Settings → API → Project URL (" + (import.meta.env.VITE_SUPABASE_URL || "missing") + "), 2) Check VITE_SUPABASE_ANON_KEY matches anon key there, 3) Restart dev server (npm run dev).");
        } else if (low.includes("invalid api key") || low.includes("api key")) {
          setError("Invalid API key — .env URL/key mismatch. Copy BOTH Project URL and anon public key from Dashboard → Settings → API, paste into .env, then restart dev server (npm run dev).");
        } else if (low.includes("email not confirmed")) {
          setError("Email not confirmed — disable Confirm email in Dashboard → Auth → Configuration → Email, or manually confirm the user in Dashboard → Auth → Users.");
        } else { setError(msg || "Renter login failed — ask admin to confirm your email/phone is saved under your tenant record"); }
      }
    finally { setBusy(false); }
  };

  return (
    <div className="rlm-login-screen">
      <div className="rlm-login-card">
        <div className="rlm-login-photo">
          <div>
            <div className="rlm-login-photo-caption">BeDa Rooms</div>
            <div className="rlm-login-photo-sub">Cozy stays, on-time rent — manage tenants, dues &amp; receipts in one place.</div>
          </div>
        </div>
        <div className="rlm-login-form">
        <div style={{ display:"flex", alignItems:"center", gap:10, marginBottom:4 }}>
          <img src="/favicon-32.png?v=5" alt="BeDa Rooms logo" style={{ width:38, height:38, borderRadius:"50%", objectFit:"cover", boxShadow:"0 4px 14px rgba(20,32,31,.25)" }} />
          <div style={{ fontFamily:"var(--font-display)", fontSize:22, fontWeight:700, color:"#1B2A28" }}>Welcome back</div>
        </div>
        <div style={{ fontSize:13, color:"#5b6663", marginBottom:12 }}>Choose how to sign in — Admin (owner) or Renter (email).</div>
        <div style={{ display:"flex", gap:8, marginBottom:16 }}>
          <button onClick={()=>{ setTab("admin"); setError(""); }} className={tab==="admin" ? "rlm-btn rlm-btn-primary" : "rlm-btn rlm-btn-ghost"} style={{ flex:1, justifyContent:"center" }}>Admin</button>
          <button onClick={()=>{ setTab("renter"); setError(""); }} className={tab==="renter" ? "rlm-btn rlm-btn-primary" : "rlm-btn rlm-btn-ghost"} style={{ flex:1, justifyContent:"center" }}><Smartphone size={14}/> Renter</button>
        </div>
        {!cloudEnabled && <div style={{ background:"#FFF3CD", border:"1px solid #FFE69C", borderRadius:6, padding:10, fontSize:12, marginBottom:12 }}>Supabase not configured — renter sync needs cloud. Add <code>.env</code> and redeploy.</div>}
        {(() => {
          try {
            const url = import.meta.env.VITE_SUPABASE_URL || "";
            const key = import.meta.env.VITE_SUPABASE_ANON_KEY || "";
            if (!url || !key) return null;
            const urlRef = new URL(url).hostname.split(".")[0];
            let anonRef = "";
            try { anonRef = JSON.parse(atob(key.split(".")[1].replace(/-/g,"+").replace(/_/g,"/"))).ref || ""; } catch {}
            if (anonRef && urlRef && anonRef !== urlRef) {
              return <div style={{ background:"#F6E3DE", border:"1px solid var(--rust)", borderRadius:6, padding:10, fontSize:12, marginBottom:12, color:"var(--rust)" }}><strong>.env mismatch:</strong> URL is <code>{urlRef}</code> but anon key is for <code>{anonRef}</code> — will cause <strong>Invalid API key / Failed to fetch</strong>. Copy correct pair from Supabase Dashboard → Settings → API (Project <code>{urlRef}</code>), paste into <code>.env</code>, restart <code>npm run dev</code>. Admin sign-in requires Supabase — the user must exist in Dashboard → Auth → Users of THIS project.</div>;
            }
          } catch {}
          return null;
        })()}
        {tab==="admin" ? (
          <form onSubmit={submitAdmin}>
            <div className="rlm-field"><label className="rlm-label">Admin Email</label><input className="rlm-input" type="email" required value={email} onChange={e=>setEmail(e.target.value)} placeholder="bedarooms@gmail.com" autoComplete="email" /></div>
            <div className="rlm-field"><label className="rlm-label">Password</label>
              <div className="rlm-pass-wrap">
                <input className="rlm-input" type={showAdminPass ? "text" : "password"} required value={password} onChange={e=>setPassword(e.target.value)} placeholder="••••••••" autoComplete={mode==="signin"?"current-password":"new-password"} />
                <button type="button" className="rlm-eye-btn" tabIndex={-1} aria-label={showAdminPass ? "Hide password" : "Show password"} onClick={()=>setShowAdminPass(v=>!v)}>{showAdminPass ? <EyeOff size={18}/> : <Eye size={18}/>}</button>
              </div>
            </div>
            {error && <div style={{ background:"#F6E3DE", border:"1px solid var(--rust)", color:"var(--rust)", padding:"8px 10px", borderRadius:4, fontSize:12, marginBottom:10 }}>{error}</div>}
            <button type="submit" className="rlm-btn rlm-btn-primary" style={{ width:"100%", justifyContent:"center", padding:"10px" }} disabled={busy}>{busy ? "Please wait…" : mode==="signup" ? "Create admin account" : "Sign in as Admin"}</button>
            <div style={{ display:"flex", justifyContent:"center", marginTop:10, gap:6, flexWrap:"wrap" }}>
              <button type="button" className="rlm-btn rlm-btn-ghost" style={{ fontSize:12, padding:"6px 10px" }} onClick={()=>{ setMode(mode==="signup"?"signin":"signup"); setError(""); }}>{mode==="signup" ? "Have an account? Sign in" : "Need an account? Sign up"}</button>
            </div>
            {mode==="signin" && (
              <div style={{ display:"flex", justifyContent:"center", marginTop:6, gap:6, flexWrap:"wrap" }}>
                <button type="button" className="rlm-btn rlm-btn-ghost" style={{ fontSize:12, padding:"6px 10px" }} onClick={()=>{
                  setShowReset(v=>!v); setResetMsg(""); setError("");
                  setResetEmail(String(email).trim().toLowerCase() === ADMIN_EMAIL ? "" : String(email).trim());
                }}><KeyRound size={13}/> {showReset ? "Close reset" : "Forgot password?"}</button>
                <button type="button" className="rlm-btn rlm-btn-ghost" style={{ fontSize:12, padding:"6px 10px" }} disabled={busy || !String(email).includes("@")} onClick={async()=>{
                  setBusy(true); setError("");
                  try { await window.storage.resendConfirmation(String(email).trim().toLowerCase()); showToast("Confirmation email re-sent — check inbox/spam"); }
                  catch (err) { setError(err.message || "Resend failed — user may already be confirmed"); }
                  finally { setBusy(false); }
                }}>Resend confirmation</button>
              </div>
            )}
          </form>
        ) : (
          <form onSubmit={submitRenter}>
            {mode === "signup" ? (
              <>
                <div className="rlm-field"><label className="rlm-label">Email address (as saved by admin)</label><input className="rlm-input" type="email" required value={renterEmail} onChange={e=>setRenterEmail(e.target.value)} placeholder="you@example.com" autoComplete="email" /></div>
                <div className="rlm-field"><label className="rlm-label">Phone number (as saved by admin)</label><input className="rlm-input" type="tel" required value={phone} onChange={e=>setPhone(e.target.value)} placeholder="09xx xxx xxxx" autoComplete="tel" /></div>
              </>
            ) : (
              <div className="rlm-field"><label className="rlm-label">Email or phone number</label><input className="rlm-input" required value={renterId} onChange={e=>setRenterId(e.target.value)} placeholder="you@example.com or 09xx xxx xxxx" autoComplete="username" /></div>
            )}
            <div className="rlm-field"><label className="rlm-label">Password</label>
              <div className="rlm-pass-wrap">
                <input className="rlm-input" type={showRenterPass ? "text" : "password"} required value={renterPass} onChange={e=>setRenterPass(e.target.value)} placeholder="Create or enter password (≥6 chars)" autoComplete={mode==="signin"?"current-password":"new-password"} />
                <button type="button" className="rlm-eye-btn" tabIndex={-1} aria-label={showRenterPass ? "Hide password" : "Show password"} onClick={()=>setShowRenterPass(v=>!v)}>{showRenterPass ? <EyeOff size={18}/> : <Eye size={18}/>}</button>
              </div>
            </div>
            {error && <div style={{ background:"#F6E3DE", border:"1px solid var(--rust)", color:"var(--rust)", padding:"8px 10px", borderRadius:4, fontSize:12, marginBottom:10 }}>{error}</div>}
            <button type="submit" className="rlm-btn rlm-btn-primary" style={{ width:"100%", justifyContent:"center", padding:"10px" }} disabled={busy}>{busy ? "Please wait…" : mode==="signup" ? "Create renter account" : "Sign in as Renter"}</button>
            <div style={{ display:"flex", justifyContent:"center", marginTop:10, gap:6, flexWrap:"wrap" }}>
              <button type="button" className="rlm-btn rlm-btn-ghost" style={{ fontSize:12, padding:"6px 10px" }} onClick={()=>{ setMode(mode==="signup"?"signin":"signup"); setError(""); }}>{mode==="signup" ? "Have an account? Sign in" : "New renter? Create account"}</button>
              {mode==="signin" && (
                <button type="button" className="rlm-btn rlm-btn-ghost" style={{ fontSize:12, padding:"6px 10px" }} onClick={()=>{ setShowReset(v=>!v); setResetMsg(""); setError(""); }}><KeyRound size={13}/> {showReset ? "Close reset" : "Forgot password?"}</button>
              )}
            </div>
            <div style={{ fontSize:11, color:"#5b6663", textAlign:"center", marginTop:8 }}>Use the email admin saved under your tenant record — or your phone number. Your phone must match the Contact number admin saved for you in Tenants. You’ll then see your ID, contract, and payment history including advance/deposit.</div>
          </form>
        )}
        {showReset && (
          <div style={{ marginTop:12, border:"1px solid var(--line)", borderRadius:10, padding:12, background:"#FAF8F3" }}>
            <div style={{ fontWeight:700, fontSize:13, marginBottom:8 }}><KeyRound size={13}/> Reset password — code sent to email or phone</div>
            <div style={{ display:"flex", gap:6, marginBottom:10 }}>
              <button type="button" onClick={()=>{ setResetTab("email"); setResetMsg(""); }} className={resetTab==="email" ? "rlm-btn rlm-btn-primary" : "rlm-btn rlm-btn-ghost"} style={{ flex:1, justifyContent:"center", fontSize:12 }}><Mail size={13}/> Email</button>
              <button type="button" onClick={()=>{ setResetTab("phone"); setResetMsg(""); }} className={resetTab==="phone" ? "rlm-btn rlm-btn-primary" : "rlm-btn rlm-btn-ghost"} style={{ flex:1, justifyContent:"center", fontSize:12 }}><Smartphone size={13}/> SMS code</button>
            </div>
            {resetTab==="email" ? (
              <div>
                <div className="rlm-field"><label className="rlm-label">Account email</label><input className="rlm-input" type="email" value={resetEmail} onChange={e=>setResetEmail(e.target.value)} placeholder="you@example.com" autoComplete="email" /></div>
                <button type="button" className="rlm-btn rlm-btn-primary" style={{ width:"100%", justifyContent:"center" }} disabled={resetBusy || !String(resetEmail).includes("@")} onClick={async()=>{
                  setResetBusy(true); setResetMsg("");
                  try { await window.storage.resetPassword(String(resetEmail).trim().toLowerCase()); setResetMsg("Reset link sent to " + resetEmail + " — click it within 1 hour and you'll land back here to set a new password. Check spam too."); }
                  catch (err) { setResetMsg("Failed: " + (err.message || "unknown error")); }
                  finally { setResetBusy(false); }
                }}>{resetBusy ? "Sending…" : "Send reset link"}</button>
                <div style={{ fontSize:11, color:"#5b6663", marginTop:6 }}>Needs a working email sender in Supabase. If no email arrives, ask admin to reset it in Dashboard → Auth → Users.</div>
              </div>
            ) : (
              <div>
                {!otpSentTo ? (
                  <div>
                    <div className="rlm-field"><label className="rlm-label">Phone number (09xx xxx xxxx)</label><input className="rlm-input" type="tel" value={resetPhone} onChange={e=>setResetPhone(e.target.value)} placeholder="09xx xxx xxxx" autoComplete="tel" /></div>
                    <button type="button" className="rlm-btn rlm-btn-primary" style={{ width:"100%", justifyContent:"center" }} disabled={resetBusy || String(resetPhone).replace(/\D/g,"").length < 10} onClick={async()=>{
                      setResetBusy(true); setResetMsg("");
                      try {
                        const r = await window.storage.sendPhoneOtp(resetPhone);
                        setOtpSentTo(r.phone || resetPhone);
                        setResetMsg("Code sent via SMS to " + (r.phone || resetPhone) + " — enter it below with your new password.");
                      } catch (err) { setResetMsg("Failed: " + (err.message || "unknown error") + " — enable Phone provider + Twilio in Supabase Dashboard → Auth → Providers → Phone."); }
                      finally { setResetBusy(false); }
                    }}>{resetBusy ? "Sending…" : "Send SMS code"}</button>
                    <div style={{ fontSize:11, color:"#5b6663", marginTop:6 }}>Requires Phone auth enabled in Supabase (Twilio). See setup steps below.</div>
                  </div>
                ) : (
                  <div>
                    <div style={{ fontSize:12, marginBottom:8 }}>Code sent to <strong>{otpSentTo}</strong> <button type="button" className="rlm-btn rlm-btn-ghost" style={{ fontSize:11, padding:"2px 8px" }} onClick={()=>{ setOtpSentTo(""); setOtp(""); setResetMsg(""); }}>change</button></div>
                    <div className="rlm-field"><label className="rlm-label">6-digit SMS code</label><input className="rlm-input" inputMode="numeric" maxLength={6} value={otp} onChange={e=>setOtp(e.target.value.replace(/\D/g,"").slice(0,6))} placeholder="123456" autoComplete="one-time-code" /></div>
                    <div className="rlm-field"><label className="rlm-label">New password (≥6 chars)</label>
                      <div className="rlm-pass-wrap">
                        <input className="rlm-input" type={showNewPass ? "text" : "password"} value={newPass} onChange={e=>setNewPass(e.target.value)} placeholder="New password" autoComplete="new-password" />
                        <button type="button" className="rlm-eye-btn" tabIndex={-1} aria-label={showNewPass ? "Hide password" : "Show password"} onClick={()=>setShowNewPass(v=>!v)}>{showNewPass ? <EyeOff size={18}/> : <Eye size={18}/>}</button>
                      </div>
                    </div>
                    <button type="button" className="rlm-btn rlm-btn-primary" style={{ width:"100%", justifyContent:"center" }} disabled={resetBusy || otp.length < 6 || newPass.length < 6} onClick={async()=>{
                      setResetBusy(true); setResetMsg("");
                      try {
                        await window.storage.verifyPhoneOtp(otpSentTo, otp, newPass);
                        setResetMsg("Password updated — close this panel and sign in with your new password.");
                        try { showToast("Password updated — sign in now"); } catch {}
                        setOtp(""); setNewPass(""); setOtpSentTo("");
                      } catch (err) { setResetMsg("Failed: " + (err.message || "wrong/expired code")); }
                      finally { setResetBusy(false); }
                    }}>{resetBusy ? "Verifying…" : "Verify code & set password"}</button>
                  </div>
                )}
              </div>
            )}
            {resetMsg && <div style={{ fontSize:12, marginTop:8, background:"white", border:"1px solid var(--line)", borderRadius:6, padding:"8px 10px" }}>{resetMsg}</div>}
          </div>
        )}
        <div style={{ fontSize:11, color:"#5b6663", textAlign:"center", marginTop:12 }}>Admin sees all tenants & yearly income. Renters see only their own rental info.</div>
        </div>
      </div>
    </div>
  );
}

function RenterPortal({ tenants, payments, settings, session, showToast, clearAdmin, saveTenant }) {
  const phone = session?.user?.phone || (()=>{ try{ return JSON.parse(localStorage.getItem(RENTER_KEY)||"{}").phone; }catch{return null}})() || "";
  const digits = String(phone).replace(/\D/g,"");
  const [editing, setEditing] = useState(false);
  const [editForm, setEditForm] = useState({ name: "", contact: "", room: "", roomLabel: "", address: "", idNumber: "", monthlyRent: "", dueDay: 1, moveInDate: "", paymentFrequency: "monthly" });
  const myTenant = useMemo(()=>{
    if (!digits) return null;
    return tenants.find(t=>{
      const c = String(t.contact||"").replace(/\D/g,"");
      return c && (c===digits || c.slice(-10)===digits.slice(-10) || digits.slice(-10)===c.slice(-10));
    }) || null;
  }, [tenants, digits]);
  const periods = myTenant ? getPeriodsForTenant(myTenant) : [];
  const myPayments = myTenant ? (payments[myTenant.id]||{}) : {};
  const history = useMemo(()=>{
    if (!myTenant) return [];
    const rows = [];
    Object.entries(myPayments).forEach(([key, rec])=>{
      if (rec?.status==="paid") {
        const { year, month, half } = parsePeriodKey(key);
        rows.push({ key, periodLabel: periodDisplayLabel(year, month, half), amountPaid: rec.amountPaid, paidDate: rec.paidDate, notes: rec.notes||"" });
      }
    });
    rows.sort((a,b)=> (b.paidDate||"").localeCompare(a.paidDate||""));
    return rows;
  }, [myTenant, myPayments]);
  const signOut = async()=>{
    try { localStorage.removeItem(RENTER_KEY); localStorage.removeItem(ADMIN_KEY); } catch {}
    try { await Promise.race([window.storage.signOut(), new Promise((_,rej)=>setTimeout(()=>rej(new Error("t")), 3500))]); } catch {}
    try { await clearAdmin?.(); } catch {}
    window.location.reload();
  };
  const startEdit = () => {
    if (!myTenant) return;
    setEditForm({ name: myTenant.name||"", contact: myTenant.contact||"", room: myTenant.room||"", roomLabel: myTenant.roomLabel||"", address: myTenant.address||"", idNumber: myTenant.idNumber||"", monthlyRent: myTenant.monthlyRent != null ? String(myTenant.monthlyRent) : "", dueDay: myTenant.dueDay||1, moveInDate: myTenant.moveInDate||"", paymentFrequency: myTenant.paymentFrequency||"monthly" });
    setEditing(true);
  };
  const saveMyProfile = async () => {
    if (!myTenant || !editForm.name.trim()) return;
    const updated = { ...myTenant, ...editForm, monthlyRent: Number(editForm.monthlyRent)||0 };
    try { await saveTenant(updated); } catch {}
    setEditing(false);
    showToast("Profile updated");
  };
  return (
    <div className="rlm-app">
      <div className="rlm-topbar no-print" style={{ justifyContent:"space-between", display:"flex" }}>
        <span style={{ fontFamily:"var(--font-display)", fontWeight:600 }}>BeDa Rooms — My Rental</span>
        <div style={{ display:"flex", gap:8, alignItems:"center" }}>
          <span style={{ fontSize:11, background:"rgba(255,255,255,0.15)", padding:"4px 8px", borderRadius:4 }}>{phone || session?.user?.email}</span>
          <button type="button" onClick={signOut} style={{ background:"rgba(255,255,255,0.12)", color:"white", border:"1px solid rgba(255,255,255,0.2)", padding:"4px 8px", borderRadius:4, display:"inline-flex", alignItems:"center", gap:4, cursor:"pointer" }}><LogOut size={12}/> Sign out</button>
        </div>
      </div>
      <div className="rlm-main" style={{ maxWidth:720, margin:"0 auto" }}>
        {!myTenant ? (
          <div className="rlm-card" style={{ borderColor:"var(--rust)" }}>
            <h2 style={{ marginTop:0 }}>No tenant found for {phone ? formatPhone(phone) : "your phone"}</h2>
            <p style={{ fontSize:13, color:"#5b6663" }}>Your phone isn’t linked to any tenant yet. Ask the owner (bedarooms@gmail.com) to set your <strong>Contact number</strong> in Tenants → Edit to match this phone. Then reload.</p>
            <p style={{ fontSize:12, color:"#5b6663" }}>Checked {tenants.length} tenant(s). Ensure Contact is digits only, e.g., 09xx xxx xxxx.</p>
            <button className="rlm-btn rlm-btn-ghost" onClick={()=>window.location.reload()}><RefreshCw size={14}/> Reload</button>
          </div>
        ) : (
          <>
            <h1 className="rlm-h1">Welcome, {myTenant.name}</h1>
            <p className="rlm-sub">{myTenant.room ? `${myTenant.room} • ` : ""}Move-in {formatDate(myTenant.moveInDate)} • Stayed {formatTenure(myTenant)}{leaseLabel(myTenant) !== "—" ? ` • Lease ${leaseLabel(myTenant)}` : ""} • {isSemiMonthly(myTenant) ? "15th & 30th" : `Due ${ordinal(myTenant.dueDay)}`}</p>
            <div className="rlm-card">
              <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center" }}>
                <h3 style={{ marginTop:0, fontFamily:"var(--font-display)" }}>My Information</h3>
                <button className="rlm-btn rlm-btn-ghost" style={{ padding:"4px 10px", fontSize:12 }} onClick={startEdit}>✎ Edit</button>
              </div>
              {editing ? (
                <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:12, fontSize:14, marginTop:12 }}>
                  <div className="rlm-field"><label className="rlm-label">Full name *</label><input className="rlm-input" value={editForm.name} onChange={e=>setEditForm(f=>({...f,name:e.target.value}))} required /></div>
                  <div className="rlm-field"><label className="rlm-label">Contact</label><input className="rlm-input" value={editForm.contact} onChange={e=>setEditForm(f=>({...f,contact:e.target.value}))} /></div>
                  <div className="rlm-field"><label className="rlm-label">Room</label><input className="rlm-input" value={editForm.room} onChange={e=>setEditForm(f=>({...f,room:e.target.value}))} placeholder="e.g. Room 1" /></div>
                  <div className="rlm-field"><label className="rlm-label">Room Label</label><input className="rlm-input" value={editForm.roomLabel} onChange={e=>setEditForm(f=>({...f,roomLabel:e.target.value}))} /></div>
                  <div className="rlm-field" style={{ gridColumn:"1 / -1" }}><label className="rlm-label">Address</label><input className="rlm-input" value={editForm.address} onChange={e=>setEditForm(f=>({...f,address:e.target.value}))} placeholder="Barangay, City" /></div>
                  <div className="rlm-field"><label className="rlm-label">ID Number</label><input className="rlm-input" value={editForm.idNumber} onChange={e=>setEditForm(f=>({...f,idNumber:e.target.value}))} /></div>
                  <div className="rlm-field"><label className="rlm-label">Monthly Rent</label><input className="rlm-input" type="number" step="0.01" value={editForm.monthlyRent} onChange={e=>setEditForm(f=>({...f,monthlyRent:e.target.value}))} /></div>
                  <div className="rlm-field"><label className="rlm-label">Move-in Date</label><input className="rlm-input" type="date" value={editForm.moveInDate} onChange={e=>setEditForm(f=>({...f,moveInDate:e.target.value}))} /></div>
                  <div className="rlm-field"><label className="rlm-label">Payment Schedule</label><select className="rlm-select" value={editForm.paymentFrequency} onChange={e=>setEditForm(f=>({...f,paymentFrequency:e.target.value}))}><option value="monthly">Monthly</option><option value="semimonthly">Twice a month</option></select></div>
                  <div className="rlm-field"><label className="rlm-label">Due Day</label><input className="rlm-input" type="number" min="1" max="31" value={editForm.dueDay} onChange={e=>setEditForm(f=>({...f,dueDay:Number(e.target.value)}))} /></div>
                  <div style={{ gridColumn:"1 / -1", display:"flex", gap:8, marginTop:8 }}>
                    <button className="rlm-btn rlm-btn-primary" onClick={saveMyProfile}>Save</button>
                    <button className="rlm-btn rlm-btn-ghost" onClick={()=>setEditing(false)}>Cancel</button>
                  </div>
                </div>
              ) : (
                <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:12, fontSize:14 }}>
                  <div><div className="rlm-label">ID Number</div>{myTenant.idNumber || "—"}</div>
                  <div><div className="rlm-label">Contact</div>{myTenant.contact || "—"}</div>
                  <div style={{ gridColumn:"1 / -1" }}><div className="rlm-label">Address</div>{myTenant.address || "—"}</div>
                  <div><div className="rlm-label">Monthly Rent</div><span className="rlm-mono">{formatMoney(myTenant.monthlyRent, settings.currency)}</span></div>
                  <div><div className="rlm-label">Room</div>{myTenant.room || "—"}</div>
                  <div><div className="rlm-label">Advance / Deposit</div>{depositSummary(myTenant, settings.currency)}
                    {moveinKindsFor(myTenant).map(k => {
                      const r = moveinReceipt(myTenant, k);
                      return r ? <div key={k} style={{ fontSize: 12, color: "var(--green)" }}>✓ {MOVEIN_KINDS[k].label} received {formatDate(r.date)}</div> : null;
                    })}
                  </div>
                  <div><div className="rlm-label">Status</div>{myTenant.paymentFrequency==="semimonthly" ? "Twice a month" : "Monthly"}</div>
                  <div><div className="rlm-label">Stayed so far</div>{formatTenure(myTenant)}</div>
                  <div><div className="rlm-label">Length of stay</div>{leaseLabel(myTenant)}</div>
                </div>
              )}
              {(myTenant.additionalFees||[]).length>0 && <div style={{ marginTop:12, fontSize:12, color:"#5b6663" }}>Recurring: {(myTenant.additionalFees||[]).map(f=>`${f.label} ${formatMoney(f.amount, settings.currency)}`).join(", ")}</div>}
            </div>
            <div className="rlm-card" style={{ marginTop:16 }}>
              <h3 style={{ marginTop:0, fontFamily:"var(--font-display)" }}>Payment History {history.length ? `— ${history.length} paid` : ""}</h3>
              {history.length===0 ? <p style={{ fontSize:13, color:"#5b6663" }}>No payments yet. Once owner marks rent as paid, it appears here with OR & invoice.</p> : (
                <table className="rlm-table">
                  <thead><tr><th>Period</th><th>Date paid</th><th>Amount paid</th></tr></thead>
                  <tbody>
                    {history.map(h=> (
                      <tr key={h.key}><td>{h.periodLabel}</td><td className="rlm-mono">{formatDate(h.paidDate)}</td><td className="rlm-mono">{formatMoney(h.amountPaid, settings.currency)}</td></tr>
                    ))}
                  </tbody>
                </table>
              )}
              {myTenant && history.length>0 && <div style={{ fontSize:12, color:"#5b6663", marginTop:8 }}>Total paid: <span className="rlm-mono" style={{ fontWeight:700 }}>{formatMoney(history.reduce((s,h)=>s+h.amountPaid,0), settings.currency)}</span></div>}
            </div>
            <div className="rlm-card" style={{ marginTop:16 }}>
              <h3 style={{ marginTop:0, fontFamily:"var(--font-display)" }}>My Contract</h3>
              <p style={{ fontSize:13, color:"#5b6663" }}>Your signed rental agreement (read-only).</p>
<div className="rlm-printable" style={{ border:"1px solid var(--line)", borderRadius:6, padding:16, background:"white", fontSize:13, lineHeight:1.6 }}>
  <div style={{ textAlign:"center", marginBottom:8 }}>
    <div style={{ fontFamily:"var(--font-display)", fontWeight:700, textAlign:"center", marginBottom:6 }}>ROOM RENTAL AGREEMENT</div>
    <img
      src="/favicon-32.png?v=5"
      alt="BeDa Rooms logo"
      style={{ width:32, height:32, display:"block", margin:"0 auto 8px", borderRadius:"50%" }}
      onError={(e) => { e.currentTarget.style.display = "none"; const sib = e.currentTarget.nextElementSibling; if (sib) sib.style.display = "block"; }}
    />
    <span style={{ display:"none", fontFamily:"var(--font-display)", fontWeight:700, color:"var(--ink)" }}>BeDa Rooms</span>
  </div>
  <div style={{ textAlign:"center", fontSize:11, color:"#5b6663", marginBottom:12 }}>Tenant: {myTenant.name} • {myTenant.room || ""} • {formatDate(myTenant.moveInDate)}</div>
                <p><strong>Landlord:</strong> {settings.landlordName || "—"} — {settings.landlordAddress || ""}</p>
                <p><strong>Tenant:</strong> {myTenant.name} ({myTenant.idNumber || "—"}) — {myTenant.address || ""}</p>
                <p><strong>Rent:</strong> {isSemiMonthly(myTenant) ? `${formatMoney(myTenant.monthlyRent, settings.currency)}/mo split 15th & 30th` : `${formatMoney(myTenant.monthlyRent, settings.currency)}/mo due ${ordinal(myTenant.dueDay)}`}</p>
                <p><strong>Advance/Deposit:</strong> {depositSummary(myTenant, settings.currency)}</p>
                {moveinKindsFor(myTenant).map(k => {
                  const r = moveinReceipt(myTenant, k);
                  return r ? <p key={k} style={{ fontSize: 13 }}><strong>{MOVEIN_KINDS[k].label}:</strong> {moveinReceiptSummary(myTenant, k, settings.currency)}</p> : null;
                })}
                <p style={{ fontSize:12, color:"#5b6663" }}>This is your copy. Ask owner for signed Official Receipt for each paid period.</p>
                <button className="rlm-btn rlm-btn-ghost no-print" style={{ marginTop:8 }} onClick={()=>window.print()}><Printer size={14}/> Print contract</button>
              </div>
            </div>
            <div style={{ marginTop:12, fontSize:11, color:"#5b6663" }}>Need help? Contact owner: {settings.landlordContact || "bedarooms@gmail.com"}</div>
          </>
        )}
      </div>
    </div>
  );
}
function formatPhone(p){ const d=String(p).replace(/\D/g,""); if(d.length===11) return d.replace(/(\d{4})(\d{3})(\d{4})/,"$1 $2 $3"); return p; }

function StatusStamp({ status, size = "sm" }) {
  const cfg = {
    paid: { label: "Paid", color: "var(--green)", Icon: CheckCircle2 },
    overdue: { label: "Overdue", color: "var(--rust)", Icon: AlertTriangle },
    due: { label: "Due", color: "var(--brass)", Icon: Clock },
  }[status] || { label: status, color: "var(--line)", Icon: Clock };
  const { label, color, Icon } = cfg;
  const dims = size === "lg" ? { w: 96, h: 96, fs: 13 } : { w: 62, h: 62, fs: 10 };
  return (
    <div style={{
      width: dims.w, height: dims.h, borderRadius: "50%", border: `2px dashed ${color}`,
      color, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
      transform: "rotate(-8deg)", fontFamily: "var(--font-display)", textTransform: "uppercase",
      letterSpacing: "0.06em", fontWeight: 600, fontSize: dims.fs, gap: 2, flexShrink: 0,
    }}>
      <Icon size={size === "lg" ? 22 : 16} />
      {label}
    </div>
  );
}

export default function RoomRentalManager() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saveError, setSaveError] = useState(false);
  // syncStatus: 'unknown' | 'synced' | 'local-only' — drives the banner that tells
  // the owner whether tenants actually reached Supabase (visible on phone or not).
  const [syncStatus, setSyncStatus] = useState({ state: "unknown", detail: "" });
  const [toast, setToast] = useState(null);
  const showToast = (msg, ms=3200) => { setToast(msg); setTimeout(()=>setToast(null), ms); };
  const online = useOnline();
  const pwa = usePWA();
  const sw = useSWUpdate();
  const { session, authLoading, cloudEnabled, clearAdmin } = useSupabaseAuth();
  // Password-recovery mode: user clicked the Supabase email link.
  const [recovering, setRecovering] = useState(() => isRecoveryUrl());
  useEffect(() => {
    if (!supabase) return;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") setRecovering(true);
    });
    return () => subscription.unsubscribe();
  }, []);
  const [tab, setTab] = useState(() => {
    const hash = (typeof location !== "undefined" && location.hash.replace("#","")) || "";
    const ls = (()=>{ try{ return localStorage.getItem(TAB_KEY);}catch{return null}})();
    const valid = ["dashboard","tenants","payments","invoice","receipt","movein","contract","settings"];
    if (valid.includes(hash)) return hash;
    if (valid.includes(ls)) return ls;
    return "dashboard";
  });
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [tenantForm, setTenantForm] = useState(null);
  const [selectedTenantId, setSelectedTenantId] = useState(null);
  const [invoicePeriodKey, setInvoicePeriodKey] = useState(null);
  const [receiptPeriodKey, setReceiptPeriodKey] = useState(null);
  const [payingKey, setPayingKey] = useState(null);
  const [paymentForm, setPaymentForm] = useState({ amount: "", date: todayISO(), method: "Cash" });
  const [chargesOpenKey, setChargesOpenKey] = useState(null);
  const [chargeInput, setChargeInput] = useState({ label: "", amount: "" });
  const [notesOpenKey, setNotesOpenKey] = useState(null);
  const [noteInput, setNoteInput] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);

  // persist tab
  useEffect(()=> {
    try{ localStorage.setItem(TAB_KEY, tab); }catch{}
    if (location.hash.replace("#","") !== tab) history.replaceState(null,"","#"+tab);
    setDrawerOpen(false);
  }, [tab]);
  // handle browser back/forward hash
  useEffect(()=>{
    const onHash=()=>{ const h=location.hash.replace("#",""); const valid=["dashboard","tenants","payments","invoice","receipt","movein","contract","settings"]; if(valid.includes(h)) setTab(h); };
    window.addEventListener("hashchange", onHash); return ()=>window.removeEventListener("hashchange", onHash);
  },[]);

  // Load with cloud+local MERGE (never overwrite): snapshot local first (storage.get
  // mirrors cloud over local), then union both and silently heal cloud/local if diverged.
  // Re-run on auth change.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const localRaw = (() => { try { return localStorage.getItem(`rlm:user:${STORAGE_KEY}`); } catch { return null; } })();
        const res = await window.storage.get(STORAGE_KEY);
        if (cancelled) return;
        let cloudParsed = null;
        let localParsed = null;
        try { cloudParsed = res && res.value ? JSON.parse(res.value) : null; } catch { cloudParsed = null; }
        try { localParsed = localRaw ? JSON.parse(localRaw) : null; } catch { localParsed = null; }
        const merged = mergeRentalData(cloudParsed, localParsed);
        if (merged) {
          const next = { tenants: merged.tenants || [], payments: merged.payments || {}, settings: { ...DEFAULT_SETTINGS, ...(merged.settings || {}) } };
          setData(next);
          // heal divergence (e.g. saved offline, stale cloud): write merged back silently
          try {
            if (stableStringify(next) !== stableStringify(cloudParsed) || stableStringify(next) !== stableStringify(localParsed)) {
              await window.storage.set(STORAGE_KEY, JSON.stringify(next));
            }
          } catch {}
          // --- sync banner: tell the owner whether this data is really in the cloud ---
          try {
            const cloudErr = window.storage?.lastCloudError?.() || null;
            const cloudOk = window.storage?.lastCloudOk?.() === true;
            const sess = session;
            if (!cloudEnabled) {
              setSyncStatus({ state: "local-only", detail: "Supabase not configured — data lives in this browser only." });
            } else if (sess && isLocalOnlySession(sess)) {
              setSyncStatus({ state: "local-only", detail: "Signed in locally (offline mode) — NOT synced to Supabase." });
            } else if (sess && isCloudSession(sess)) {
              if (cloudOk && !cloudErr) setSyncStatus({ state: "synced", detail: "" });
              else setSyncStatus({ state: "local-only", detail: cloudErr || "Cloud save didn't confirm — data is in this browser only for now." });
            } else {
              setSyncStatus(prev => prev.state === "unknown" ? { state: "local-only", detail: "Sign in as Admin to sync across devices." } : prev);
            }
          } catch {}
        } else {
          setData({ tenants: [], payments: {}, settings: { ...DEFAULT_SETTINGS } });
        }
      } catch (e) {
        if (!cancelled) setData({ tenants: [], payments: {}, settings: { ...DEFAULT_SETTINGS } });
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [session?.user?.id]);

  async function persist(next) {
    setData(next);
    try {
      const res = await window.storage.set(STORAGE_KEY, JSON.stringify(next));
      if (!res) {
        setSaveError(true);
        showToast("Storage full — try exporting and resetting data");
        return false;
      }
      setSaveError(false);
      // --- surface cloud failures LOUDLY: local write succeeded but Supabase
      // didn't confirm. Previously this silently said "Tenant added" while the
      // phone showed nothing. Now the banner + toast say NOT synced + why. ---
      try {
        const cloudErr = window.storage?.lastCloudError?.() || null;
        const cloudOk = window.storage?.lastCloudOk?.() === true;
        if (cloudEnabled && session && isCloudSession(session)) {
          if (cloudOk && !cloudErr) {
            setSyncStatus({ state: "synced", detail: "" });
          } else {
            setSyncStatus({ state: "local-only", detail: cloudErr || "Cloud save didn't confirm." });
            showToast(`Saved in THIS browser only — NOT synced: ${cloudErr || "cloud unreachable"}. It will NOT show on your phone until sync works.`);
          }
        } else if (!cloudEnabled || (session && isLocalOnlySession(session))) {
          setSyncStatus({ state: "local-only", detail: "Local mode — sign in with your Supabase account to sync to your phone." });
        }
      } catch {}
      return true;
    } catch (e) {
      setSaveError(true);
      showToast("Could not save — check storage");
      return false;
    }
  }

  // Manual "Sync now" — re-pushes the current in-memory data to Supabase
  // (used by the local-only banner after going back online / fixing .env).
  async function syncNow() {
    if (!data) return;
    showToast("Syncing to cloud…");
    try {
      const res = await window.storage.set(STORAGE_KEY, JSON.stringify(data));
      const cloudErr = window.storage?.lastCloudError?.() || null;
      const cloudOk = window.storage?.lastCloudOk?.() === true;
      if (res && cloudEnabled && session && isCloudSession(session) && cloudOk && !cloudErr) {
        setSyncStatus({ state: "synced", detail: "" });
        showToast(`Synced ✓ ${data.tenants?.length || 0} tenant(s) now in the cloud — open the site on your phone with the SAME admin login to see them.`);
      } else {
        setSyncStatus({ state: "local-only", detail: cloudErr || "Sync didn't confirm." });
        showToast(`Still not synced: ${cloudErr || "check internet / Supabase setup"}`);
      }
    } catch (e) {
      showToast("Sync failed: " + (e.message || "unknown error"));
    }
  }

  const tenants = data?.tenants || [];
  const payments = data?.payments || {};
  const settings = data?.settings || DEFAULT_SETTINGS;
  const selectedTenant = useMemo(() => tenants.find(t => t.id === selectedTenantId) || null, [tenants, selectedTenantId]);

  useEffect(() => {
    if (!selectedTenantId && tenants.length > 0) setSelectedTenantId(tenants[0].id);
  }, [tenants, selectedTenantId]);

  useEffect(() => { setInvoicePeriodKey(null); setPayingKey(null); setChargesOpenKey(null); setNotesOpenKey(null); }, [selectedTenantId]);

   async function saveTenant(t, opts = {}) {
    const currentTenants = (data?.tenants || []);
    const clean = { ...t };
    delete clean.__previous;
    if (!clean.status) clean.status = "active";
    if (clean.status !== "moved-out") delete clean.moveOutDate;
    const exists = currentTenants.some(x => x.id === clean.id);
    const next = {
      tenants: exists ? currentTenants.map(x => x.id === clean.id ? clean : x) : [...currentTenants, clean],
      payments: data?.payments || {},
      settings: data?.settings || DEFAULT_SETTINGS,
    };
    await persist(next);
    setTenantForm(null);
    if (!exists) setSelectedTenantId(clean.id);
    if (!opts.silent) showToast(exists ? "Tenant updated" : clean.status === "moved-out" ? "Previous renter added to history" : "Tenant added");
  }

  function deleteTenant(id) {
    const nextPayments = { ...payments };
    delete nextPayments[id];
    const next = { ...data, tenants: tenants.filter(t => t.id !== id), payments: nextPayments };
    persist(next);
    setConfirmDeleteId(null);
    if (selectedTenantId === id) setSelectedTenantId(null);
    showToast("Tenant removed");
  }

  function markPaid(tenant, period) {
    const dueDate = dueDateFor(tenant, period.year, period.month, period.half);
    const paidDateObj = new Date(paymentForm.date + "T00:00:00");
    const semi = isSemiMonthly(tenant);
    const tenantPayments = payments[tenant.id] || {};
    const existing = tenantPayments[period.key] || {};
    const baseFull = Number(tenant.monthlyRent) || 0;
    const recFull = recurringTotal(tenant);
    const subtotal = (semi ? baseFull / 2 : baseFull) + (semi ? recFull / 2 : recFull) + (existing.charges || []).reduce((s, c) => s + (Number(c.amount) || 0), 0);
    const { daysLate, interest: interestApplied } = lateInterestFor(subtotal, dueDate, paidDateObj, semi);
    const rec = { ...existing, amountPaid: Number(paymentForm.amount) || 0, paidDate: paymentForm.date, interestApplied, daysLate, status: "paid", paymentMethod: normalizeMethod(paymentForm.method || existing.paymentMethod || "Cash") };
    persist({ ...data, payments: { ...payments, [tenant.id]: { ...tenantPayments, [period.key]: rec } } });
    setPayingKey(null);
    showToast(`Payment saved ✓ via ${rec.paymentMethod}`);
  }

  function undoPaid(tenant, key) {
    const tenantPayments = { ...(payments[tenant.id] || {}) };
    const existing = tenantPayments[key] || {};
    const { amountPaid, paidDate, interestApplied, daysLate, status, paymentMethod, ...rest } = existing;
    const hasData = (rest.charges && rest.charges.length > 0) || (rest.notes && String(rest.notes).trim() !== "") || (rest.meterReadings && Object.keys(rest.meterReadings).length > 0);
    if (hasData) tenantPayments[key] = rest; else delete tenantPayments[key];
    persist({ ...data, payments: { ...payments, [tenant.id]: tenantPayments } });
    showToast("Payment undone");
  }

  function saveNote(tenant, period, text) {
    const tenantPayments = payments[tenant.id] || {};
    const existing = tenantPayments[period.key] || {};
    const rec = { ...existing, notes: text };
    persist({ ...data, payments: { ...payments, [tenant.id]: { ...tenantPayments, [period.key]: rec } } });
    setNotesOpenKey(null);
    showToast("Note saved");
  }

  function addCharge(tenant, period, label, amount) {
    if (!label.trim() || !amount) return;
    const tenantPayments = payments[tenant.id] || {};
    const existing = tenantPayments[period.key] || {};
    const charges = [...(existing.charges || []), { id: uid(), label: label.trim(), amount: Number(amount) || 0 }];
    persist({ ...data, payments: { ...payments, [tenant.id]: { ...tenantPayments, [period.key]: { ...existing, charges } } } });
    setChargeInput({ label: "", amount: "" });
    showToast("Charge added");
  }

  function removeCharge(tenant, period, chargeId) {
    const tenantPayments = payments[tenant.id] || {};
    const existing = tenantPayments[period.key] || {};
    const charges = (existing.charges || []).filter(c => c.id !== chargeId);
    persist({ ...data, payments: { ...payments, [tenant.id]: { ...tenantPayments, [period.key]: { ...existing, charges } } } });
    showToast("Charge removed");
  }

  function saveMeterReading(tenant, period, submeter, previous, current) {
    const prev = Number(previous) || 0;
    const curr = Number(current) || 0;
    const { consumption, amount } = computeMeterAmount(prev, curr, submeter.rate);
    const tenantPayments = payments[tenant.id] || {};
    const existing = tenantPayments[period.key] || {};
    const meterReadings = { ...(existing.meterReadings || {}), [submeter.id]: { previous: prev, current: curr } };
    const chargeId = meterChargeId(submeter.id);
    const otherCharges = (existing.charges || []).filter(c => c.id !== chargeId);
    const charges = [...otherCharges, { id: chargeId, label: meterChargeLabel(submeter, prev, curr, consumption), amount }];
    persist({ ...data, payments: { ...payments, [tenant.id]: { ...tenantPayments, [period.key]: { ...existing, meterReadings, charges } } } });
    showToast(`${submeter.label}: ${consumption} used → ${formatMoney(amount, settings.currency)}`);
  }

  function removeMeterReading(tenant, period, submeterId) {
    const tenantPayments = payments[tenant.id] || {};
    const existing = tenantPayments[period.key] || {};
    const meterReadings = { ...(existing.meterReadings || {}) };
    delete meterReadings[submeterId];
    const chargeId = meterChargeId(submeterId);
    const charges = (existing.charges || []).filter(c => c.id !== chargeId);
    persist({ ...data, payments: { ...payments, [tenant.id]: { ...tenantPayments, [period.key]: { ...existing, meterReadings, charges } } } });
    showToast("Reading cleared");
  }

  function saveSettings(s) { persist({ ...data, settings: s }); showToast("Settings saved"); }

  async function resetAllData() {
    const fresh = { tenants: [], payments: {}, settings: { ...DEFAULT_SETTINGS } };
    await persist(fresh);
    setSelectedTenantId(null);
    showToast("All data cleared");
  }

  async function restoreBackup(file) {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      // accept either {tenants,payments,settings} or wrapped {value:...} or full export
      let payload = parsed;
      if (payload.value) { try { payload = JSON.parse(payload.value); } catch {} }
      // if payload has tenants inside exportedAt wrapper
      if (!payload.tenants || !Array.isArray(payload.tenants)) throw new Error("Invalid backup: missing tenants");
      // prune empty payment shells like {"charges":[]} with no status/notes/meterReadings
      const rawPayments = payload.payments || {};
      const cleanedPayments = {};
      Object.entries(rawPayments).forEach(([tid, ledger]) => {
        const cleanedLedger = {};
        Object.entries(ledger || {}).forEach(([pKey, rec]) => {
          const hasPaid = rec && rec.status === "paid";
          const hasCharges = rec && Array.isArray(rec.charges) && rec.charges.length > 0;
          const hasNotes = rec && rec.notes && String(rec.notes).trim() !== "";
          const hasMeters = rec && rec.meterReadings && Object.keys(rec.meterReadings).length > 0;
          if (hasPaid || hasCharges || hasNotes || hasMeters) cleanedLedger[pKey] = rec;
        });
        if (Object.keys(cleanedLedger).length > 0) cleanedPayments[tid] = cleanedLedger;
      });
      const next = {
        tenants: payload.tenants || [],
        payments: cleanedPayments,
        settings: { ...DEFAULT_SETTINGS, ...(payload.settings || {}) },
      };
      await persist(next);
      showToast(`Restored ${next.tenants.length} tenant(s)`);
      setTab("tenants");
    } catch (e) {
      showToast("Restore failed: " + (e.message || "invalid file"));
    }
  }

  if (loading) {
    return (
      <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "#EFEDE3", fontFamily: "sans-serif", color: "#1B2A28", flexDirection:"column", gap:12 }}>
        <div style={{ width:36, height:36, border:"3px solid #C9C3B0", borderTopColor:"#1B2A28", borderRadius:"50%", animation:"spin 0.8s linear infinite" }} />
        <div>Loading your ledger…</div>
        <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
      </div>
    );
  }

  const navItems = [
    { id: "dashboard", label: "Dashboard", Icon: LayoutDashboard },
    { id: "tenants", label: "Tenants", Icon: Users },
    { id: "payments", label: "Payments", Icon: Receipt },
    { id: "invoice", label: "Invoice", Icon: FileText },
    { id: "receipt", label: "Official Receipt", Icon: Receipt },
    { id: "movein", label: "Deposit / Advance", Icon: Wallet },
    { id: "contract", label: "Contract", Icon: FileText },
    { id: "settings", label: "Settings", Icon: SettingsIcon },
  ];

  // Auth gate — nobody can open the PWA without signing in when cloud is enabled
  // Recovery links take priority: show set-new-password even with a session.
  if (recovering) {
    return <RecoveryScreen showToast={showToast} />;
  }
  if (cloudEnabled && authLoading) {
    return (
      <div style={{ minHeight:"100dvh", display:"flex", alignItems:"center", justifyContent:"center", background:"#EFEDE3", fontFamily:"sans-serif", color:"#1B2A28", flexDirection:"column", gap:12 }}>
        <div style={{ width:32, height:32, border:"3px solid #C9C3B0", borderTopColor:"#1B2A28", borderRadius:"50%", animation:"spin 0.8s linear infinite" }} />
        <div>Checking login…</div>
        <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
      </div>
    );
  }
  if (!session) {
    return <LoginGate session={session} showToast={showToast} saveTenant={saveTenant} tenants={tenants} />;
  }
  if (isRenterSession(session)) {
    if (loading) {
      return (
        <div style={{ minHeight:"100dvh", display:"flex", alignItems:"center", justifyContent:"center", background:"#EFEDE3", fontFamily:"sans-serif", color:"#1B2A28", flexDirection:"column", gap:12 }}>
          <div style={{ width:32, height:32, border:"3px solid #C9C3B0", borderTopColor:"#1B2A28", borderRadius:"50%", animation:"spin 0.8s linear infinite" }} />
          <div>Loading your rental…</div>
          <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
        </div>
      );
    }
    const renterPhone = session?.user?.phone || null;
    const renterEmail = String(session?.user?.email || "").trim().toLowerCase();
    const renterTenant = tenants.find(t => {
      // match by login email (saved by admin) first, then by contact phone
      const em = String(t.email || "").trim().toLowerCase();
      if (renterEmail && em && em === renterEmail) return true;
      if (!renterPhone) return false;
      const c = String(t.contact||"").replace(/\D/g,"");
      const rp = String(renterPhone).replace(/\D/g,"");
      return c && rp && (c === rp || c.slice(-10) === rp.slice(-10));
    }) || null;
    const renterPayments = renterTenant ? (payments[renterTenant.id] || {}) : {};
    const renterPaymentList = Object.entries(renterPayments).flatMap(([key, rec]) => ({
      id: key, period: key, status: rec.status, amount: rec.amountPaid, paidAt: rec.paidDate, dueDate: rec.dueDate, tenantId: renterTenant.id, paymentMethod: rec.paymentMethod || null
    }));

    function markPaidOnline(tenant, periodKey, method) {
      if (!tenant || !tenant.id) return false;
      const tenantPayments = { ...(data.payments[tenant.id] || {}) };
      const existing = tenantPayments[periodKey] || {};
      const now = new Date().toISOString().slice(0, 10);
      const { year, month, half } = parsePeriodKey(periodKey);
      const dueDate = dueDateFor(tenant, year, month, half);
      const semi = isSemiMonthly(tenant);
      const baseFull = Number(tenant.monthlyRent) || 0;
      const recFull = recurringTotal(tenant);
      const subtotal = (semi ? baseFull / 2 : baseFull) + (semi ? recFull / 2 : recFull) + (existing.charges || []).reduce((s, c) => s + (Number(c.amount) || 0), 0);
      const { daysLate, interest: interestApplied } = lateInterestFor(subtotal, dueDate, new Date(), semi);
      tenantPayments[periodKey] = {
        ...existing,
        amountPaid: Number(existing.amountPaid) || Number(subtotal) || Number(tenant.monthlyRent),
        paidDate: now,
        interestApplied,
        daysLate,
        status: "paid",
        paymentMethod: normalizeMethod(method)
      };
      const nextData = { ...data, payments: { ...data.payments, [tenant.id]: tenantPayments } };
      persist(nextData);
      return true;
    }

    return <RenterDashboard
      tenant={renterTenant}
      payments={renterPaymentList}
      settings={settings}
      onSignOut={async()=>{ try{ localStorage.removeItem("rlm:renter-auth"); localStorage.removeItem("rlm:admin-auth"); }catch{} try{ await window.storage.signOut(); }catch{} window.location.reload(); }}
      isOnline={online}
      onPayOnline={markPaidOnline}
    />;
  }

  return (
    <div className="rlm-app">
      {/* Topbar for mobile */}
      <div className="rlm-topbar no-print">
        <div style={{ display:"flex", alignItems:"center", gap:10 }}>
          <button aria-label="Open navigation menu" onClick={()=>setDrawerOpen(true)}><Menu size={18} /> Menu</button>
          <span style={{ fontFamily:"var(--font-display)", fontWeight:600 }}>BeDa Rooms</span>
        </div>
        <div style={{ display:"flex", alignItems:"center", gap:8 }}>
           {session?.user && <span style={{ fontSize:11, background:"rgba(255,255,255,0.15)", padding:"4px 8px", borderRadius:4 }}>Admin</span>}
           {!online && <span style={{ fontSize:11, background:"rgba(255,255,255,0.15)", padding:"4px 8px", borderRadius:4, display:"inline-flex", alignItems:"center", gap:4 }}><WifiOff size={12}/> Offline</span>}
           {pwa.canInstall && <button type="button" onClick={pwa.prompt} style={{ background:"var(--brass)", color:"white", border:"none" }}><Smartphone size={14}/> Install</button>}
         </div>
      </div>

      {/* Sidebar */}
      <nav className={`rlm-sidebar no-print ${drawerOpen ? "open" : ""}`} aria-label="Main navigation" id="rlm-sidebar">
        <div className="rlm-brand"><img className="rlm-logo" src="/favicon-32.png?v=5" alt="BeDa Rooms logo" />BeDa Rooms<span>Rental Management • v{APP_VERSION}</span></div>
        {navItems.map(({ id, label, Icon }) => (
          <button
            key={id}
            className={`rlm-nav-item ${tab === id ? "active" : ""}`}
            onClick={() => setTab(id)}
            aria-current={tab===id ? "page" : undefined}
            style={{ background:"transparent", border:"none", borderLeft: tab===id ? "3px solid var(--brass)" : "3px solid transparent", textAlign:"left", width:"100%" }}
          >
            <Icon size={16} /> {label}
          </button>
        ))}
        {session?.user && (
          <button
            type="button"
            className="rlm-nav-item"
            onClick={async()=>{
              try { localStorage.removeItem(ADMIN_KEY); localStorage.removeItem(RENTER_KEY); } catch {}
              try { await Promise.race([window.storage.signOut(), new Promise((_,rej)=>setTimeout(()=>rej(new Error("t")), 3500))]); } catch {}
              try { await clearAdmin?.(); } catch {}
              try { showToast("Signed out"); } catch {}
              window.location.reload();
            }}
            style={{ background:"transparent", border:"none", borderLeft:"3px solid transparent", textAlign:"left", width:"100%", color:"rgba(248,246,239,0.85)", marginTop:8 }}
          >
            <LogOut size={16}/> Sign out
          </button>
        )}
        <div style={{ marginTop:"auto", padding:"14px 20px", borderTop:"1px solid rgba(255,255,255,0.12)", fontSize:11, color:"rgba(248,246,239,0.6)", fontFamily:"var(--font-mono)" }}>
            <div style={{ display:"flex", alignItems:"center", gap:6, marginBottom:6 }}>
              <Home size={12}/> {activeTenants(tenants).length} tenant{activeTenants(tenants).length===1?"":"s"} • {online ? "Online" : "Offline"}
            </div>
            <div style={{ opacity:0.7 }}>{pwa.isStandalone ? "Installed ✓" : "Add to Home Screen for offline use"}</div>
         </div>
      </nav>
      {drawerOpen && <div className="rlm-drawer-overlay" onClick={()=>setDrawerOpen(false)} aria-hidden="true" />}

      <div className="rlm-main">
        <AuthPanel session={session} showToast={showToast} />
        {!cloudEnabled && online && (
          <div className="no-print" style={{ background:"#FFF3CD", border:"1px solid #FFE69C", color:"#664D03", padding:"8px 12px", borderRadius:4, marginBottom:12, fontSize:12 }}>
            Local-only mode — data on this device only. Configure Supabase to sync across devices (see Settings).
          </div>
        )}
        {!online && (
          <div className="rlm-offline-bar no-print" role="status"><WifiOff size={12} style={{ verticalAlign:"middle", marginRight:6 }}/> You are offline — data is saved locally and will sync when you reconnect. Invoices & contracts still work.</div>
        )}
        {sw.offlineReady && (
          <div className="rlm-update-banner no-print" role="status">
            <span><CheckCircle2 size={14} style={{ verticalAlign:"middle", marginRight:6 }}/> App ready for offline use.</span>
            <button className="rlm-btn rlm-btn-ghost" style={{ padding:"4px 10px" }} onClick={sw.dismiss}>Dismiss</button>
          </div>
        )}
        {sw.needRefresh && (
          <div className="rlm-update-banner no-print" role="alert">
            <span><RefreshCw size={14} style={{ verticalAlign:"middle", marginRight:6 }}/> New version available.</span>
            <div style={{ display:"flex", gap:8 }}>
              <button className="rlm-btn rlm-btn-primary" style={{ padding:"6px 12px" }} onClick={sw.reload}>Update now</button>
              <button className="rlm-btn rlm-btn-ghost" style={{ padding:"6px 12px" }} onClick={sw.dismiss}>Later</button>
            </div>
          </div>
        )}
        {pwa.canInstall && !pwa.isStandalone && (
          <div className="rlm-install-banner no-print">
            <span><Smartphone size={14} style={{ verticalAlign:"middle", marginRight:6 }}/> Install BeDa Rooms on your device for one-tap access & offline use.</span>
            <div style={{ display:"flex", gap:8 }}>
              <button className="rlm-btn rlm-btn-brass" style={{ padding:"6px 14px" }} onClick={async()=>{ const ok=await pwa.prompt(); if(ok) showToast("Thanks — install started"); }}>Install</button>
              <button className="rlm-btn rlm-btn-ghost" style={{ padding:"6px 10px", color:"white", borderColor:"rgba(255,255,255,0.3)" }} onClick={()=>showToast("You can install later from your browser menu → Install app")}>Not now</button>
            </div>
          </div>
        )}
        {saveError && (
          <div className="no-print" style={{ background: "#F6E3DE", border: "1px solid var(--rust)", color: "var(--rust)", padding: "10px 14px", borderRadius: 4, marginBottom: 16, fontSize: 13 }}>
            Couldn't save your last change — storage may be full. Export a backup, then reset.
          </div>
        )}
        {syncStatus.state === "local-only" && (
          <div className="no-print" role="alert" style={{ background: "#FFF3CD", border: "1px solid #FFE69C", color: "#664D03", padding: "10px 14px", borderRadius: 4, marginBottom: 16, fontSize: 13 }}>
            <strong>⚠️ Saved in this browser only — NOT on your phone yet</strong>
            {syncStatus.detail ? <> ({syncStatus.detail})</> : null}
            <br />
            To see tenants on your phone: 1) stay signed in as Admin on both devices,
            2) make sure you're online, 3) tap <strong>Sync now</strong>. If it keeps failing, check <code>.env</code> Supabase URL/key, run <code>supabase/SETUP-ALL.sql</code> once, and redeploy.
            <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
              <button type="button" className="rlm-btn rlm-btn-primary" style={{ padding: "6px 12px" }} onClick={syncNow}><RefreshCw size={14} /> Sync now ({tenants.length} tenant{tenants.length === 1 ? "" : "s"})</button>
              <button type="button" className="rlm-btn rlm-btn-ghost" style={{ padding: "6px 12px" }} onClick={() => { try { const payload = { exportedAt: new Date().toISOString(), version: APP_VERSION, tenants, payments, settings }; downloadFile(`rental-manager-backup-${todayISO()}.json`, JSON.stringify(payload, null, 2), "application/json"); } catch {} }}>Export backup</button>
            </div>
          </div>
        )}
        {tab === "dashboard" && (
          <Dashboard tenants={tenants} payments={payments} settings={settings} onGoTenants={() => setTab("tenants")} showToast={showToast} />
        )}

        {tab === "tenants" && (
          <TenantsTab
            tenants={tenants}
            tenantForm={tenantForm}
            setTenantForm={setTenantForm}
            saveTenant={saveTenant}
            settings={settings}
            confirmDeleteId={confirmDeleteId}
            setConfirmDeleteId={setConfirmDeleteId}
            deleteTenant={deleteTenant}
          />
        )}

        {tab === "payments" && (
          <PaymentsTab
            tenants={tenants} payments={payments} settings={settings}
            selectedTenant={selectedTenant} selectedTenantId={selectedTenantId} setSelectedTenantId={setSelectedTenantId}
            payingKey={payingKey} setPayingKey={setPayingKey}
            paymentForm={paymentForm} setPaymentForm={setPaymentForm}
            chargesOpenKey={chargesOpenKey} setChargesOpenKey={setChargesOpenKey}
            chargeInput={chargeInput} setChargeInput={setChargeInput}
            notesOpenKey={notesOpenKey} setNotesOpenKey={setNotesOpenKey}
            noteInput={noteInput} setNoteInput={setNoteInput} saveNote={saveNote}
            addCharge={addCharge} removeCharge={removeCharge}
            saveMeterReading={saveMeterReading} removeMeterReading={removeMeterReading}
            markPaid={markPaid} undoPaid={undoPaid}
            goInvoice={(key) => { setInvoicePeriodKey(key); setTab("invoice"); }}
            goReceipt={(key) => { setReceiptPeriodKey(key); setTab("receipt"); }}
            onSaveTenant={saveTenant} showToast={showToast}
          />
        )}

        {tab === "invoice" && (
          <InvoiceTab
            tenants={tenants} payments={payments} settings={settings}
            selectedTenant={selectedTenant} selectedTenantId={selectedTenantId} setSelectedTenantId={setSelectedTenantId}
            invoicePeriodKey={invoicePeriodKey} setInvoicePeriodKey={setInvoicePeriodKey}
          />
        )}

        {tab === "receipt" && (
          <OfficialReceiptTab
            tenants={tenants} payments={payments} settings={settings}
            selectedTenant={selectedTenant} selectedTenantId={selectedTenantId} setSelectedTenantId={setSelectedTenantId}
            receiptPeriodKey={receiptPeriodKey} setReceiptPeriodKey={setReceiptPeriodKey}
          />
        )}

        {tab === "movein" && (
          <MoveinTab
            tenants={tenants} settings={settings}
            selectedTenant={selectedTenant} selectedTenantId={selectedTenantId} setSelectedTenantId={setSelectedTenantId}
            onSaveTenant={saveTenant} showToast={showToast}
          />
        )}
        {tab === "contract" && (
          <ContractTab
            tenants={tenants} settings={settings}
            selectedTenant={selectedTenant} selectedTenantId={selectedTenantId} setSelectedTenantId={setSelectedTenantId}
            onSaveTenant={saveTenant} showToast={showToast}
          />
        )}

        {tab === "settings" && (
          <SettingsTab settings={settings} saveSettings={saveSettings} onReset={resetAllData} tenants={tenants} payments={payments} onRestore={restoreBackup} cloudOn={cloudEnabled && isCloudSession(session)} />
        )}

        <footer className="no-print" style={{ marginTop:32, paddingTop:16, borderTop:"1px solid var(--line)", fontSize:11, color:"#5b6663", fontFamily:"var(--font-mono)", display:"flex", justifyContent:"space-between", flexWrap:"wrap", gap:8 }}>
           <span>BeDa Rooms{settings.tin ? ` • TIN ${settings.tin}` : ""}</span>
            <span>{activeTenants(tenants).length} active • {tenants.length} total on file</span>
         </footer>
      </div>

      {toast && <div className="rlm-toast no-print" role="status" aria-live="polite"><CheckCircle2 size={16}/> {toast}</div>}
    </div>
  );
}

function RenterIntakeCard({ showToast }) {
  const [text, setText] = useState(loadIntakeTemplate);
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  const persistText = (v) => {
    setText(v);
    try { localStorage.setItem(INTAKE_KEY, v); } catch {}
  };

  const copyText = async () => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // fallback for older browsers / non-secure context
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand("copy"); } catch {}
      document.body.removeChild(ta);
    }
    setCopied(true);
    try { showToast?.("Info request copied — ready to paste"); } catch {}
    setTimeout(() => setCopied(false), 2000);
  };

  const smsHref = `sms:?&body=${encodeURIComponent(text)}`;
  const emailHref = `mailto:?subject=${encodeURIComponent("BeDa Rooms — Renter Information")}&body=${encodeURIComponent(text)}`;
  const reset = () => {
    persistText(RENTER_INTAKE_TEMPLATE);
    try { showToast?.("Template reset"); } catch {}
  };

  const sendViaMessenger = async () => {
    await copyText();
    // Messenger has no official pre-filled-text URL, so copy first then open Messenger
    window.open("https://www.messenger.com/", "_blank", "noopener");
  };

  const shareNative = async () => {
    if (navigator.share) {
      try { await navigator.share({ title: "BeDa Rooms — Renter Information", text }); return; }
      catch { /* user cancelled — fall through */ }
    }
    copyText();
  };

  return (
    <div className="rlm-card no-print" style={{ borderColor: "var(--brass)", marginBottom: 16 }}>
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        aria-expanded={open}
        style={{ background: "transparent", border: "none", width: "100%", display: "flex", justifyContent: "space-between", alignItems: "center", cursor: "pointer", padding: 0, textAlign: "left" }}
      >
        <span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 16, fontWeight: 700, fontFamily: "var(--font-display)" }}>
            <Send size={16} /> New Renter Info Request
          </span>
          <span style={{ display: "block", fontSize: 12, color: "#5b6663", marginTop: 4 }}>
            {open ? "Tap to collapse" : "Ready-to-send onboarding form — SMS, email, or Messenger"} • {text.length} chars
          </span>
        </span>
        <ChevronDown size={18} style={{ transform: open ? "rotate(180deg)" : "none", transition: "transform 0.15s", flexShrink: 0 }} />
      </button>

      {open && (
        <div style={{ marginTop: 12 }}>
          <textarea
            className="rlm-input"
            rows={14}
            value={text}
            onChange={e => persistText(e.target.value)}
            aria-label="Renter info request message (editable)"
            style={{ fontFamily: "var(--font-mono, monospace)", fontSize: 12.5, lineHeight: 1.6, whiteSpace: "pre-wrap" }}
          />
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
            <button type="button" className="rlm-btn rlm-btn-primary" onClick={copyText}>
              <Copy size={14} /> {copied ? "Copied ✓" : "Copy text"}
            </button>
            <a className="rlm-btn rlm-btn-ghost" href={smsHref} style={{ textDecoration: "none" }}>
              <MessageSquareText size={14} /> Text / SMS
            </a>
            <a className="rlm-btn rlm-btn-ghost" href={emailHref} style={{ textDecoration: "none" }}>
              <Mail size={14} /> Email
            </a>
            <button type="button" className="rlm-btn rlm-btn-ghost" onClick={sendViaMessenger} title="Copies the text, then opens Messenger so you can paste it">
              <Send size={14} /> Messenger
            </button>
            {typeof navigator !== "undefined" && navigator.share && (
              <button type="button" className="rlm-btn rlm-btn-ghost" onClick={shareNative}>
                <Send size={14} /> Share…
              </button>
            )}
            <button type="button" className="rlm-btn rlm-btn-ghost" onClick={reset} title="Restore original wording">
              <RotateCcw size={14} /> Reset
            </button>
          </div>
          <p style={{ fontSize: 11, color: "#5b6663", marginTop: 8, marginBottom: 0 }}>
            Tip: <strong>Text / SMS</strong> and <strong>Email</strong> open your messaging app with the form pre-filled.
            <strong> Messenger</strong> has no pre-fill API, so it copies the form first — then just paste it into the chat.
            Edits auto-save on this device.
          </p>
        </div>
      )}
    </div>
  );
}

function Dashboard({ tenants, payments, settings, onGoTenants, showToast }) {
  const now = new Date();
  const y = now.getFullYear(), m = now.getMonth() + 1;
  const [query, setQuery] = useState("");
  const actives = useMemo(() => activeTenants(tenants), [tenants]);
  const rows = actives.flatMap(t => {
    const halves = isSemiMonthly(t) ? ["a", "b"] : [null];
    return halves.map(half => ({ tenant: t, half, info: getPeriodInfo(t, payments, y, m, half) }));
  });
  const filteredRows = rows.filter(({tenant})=>{
    if (!query.trim()) return true;
    const q=query.toLowerCase();
    return tenant.name.toLowerCase().includes(q) || (tenant.room||"").toLowerCase().includes(q) || (tenant.idNumber||"").toLowerCase().includes(q);
  });
  const collected = rows.filter(r => r.info.status === "paid").reduce((s, r) => s + r.info.amountPaid, 0);
  const overdueTotal = rows.filter(r => r.info.status === "overdue").reduce((s, r) => s + r.info.total, 0);
  const overdueCount = rows.filter(r => r.info.status === "overdue").length;

  const history = useMemo(() => getAllPaymentHistory(tenants, payments), [tenants, payments]);
  const filteredHistory = useMemo(()=>{
    if(!query.trim()) return history;
    const q=query.toLowerCase();
    return history.filter(h=> h.tenantName.toLowerCase().includes(q) || h.room.toLowerCase().includes(q));
  }, [history, query]);

  function downloadHistoryCSV() {
    const csvRows = [["Date paid", "Tenant", "Room", "Period", "Amount paid", "Method", "Notes"]];
    filteredHistory.forEach(h => csvRows.push([h.paidDate, h.tenantName, h.room, h.periodLabel, h.amountPaid.toFixed(2), h.paymentMethod || "", h.notes || ""]));
    downloadFile(`payment-history-${todayISO()}.csv`, toCSV(csvRows), "text/csv;charset=utf-8;");
  }

  // Yearly income — owner summary (includes previous renters: real income reference)
  const yearly = useMemo(()=>{
    const map = {};
    history.forEach(h=>{
      const yr = h.paidDate ? Number(String(h.paidDate).slice(0,4)) : null;
      if (!yr) return;
      if (!map[yr]) map[yr] = { year: yr, total: 0, count: 0, byMonth: Array(12).fill(0), byTenant: {} };
      map[yr].total += Number(h.amountPaid)||0;
      map[yr].count += 1;
      const mo = Number(String(h.paidDate).slice(5,7))-1;
      if (mo>=0 && mo<12) map[yr].byMonth[mo] += Number(h.amountPaid)||0;
      map[yr].byTenant[h.tenantName] = (map[yr].byTenant[h.tenantName]||0) + Number(h.amountPaid)||0;
    });
    return Object.values(map).sort((a,b)=>b.year - a.year);
  }, [history]);
  const [yearSel, setYearSel] = useState(()=> new Date().getFullYear());
  const yearData = useMemo(()=> yearly.find(x=>x.year===yearSel) || yearly[0] || null, [yearly, yearSel]);
  const allYears = yearly.map(x=>x.year);
  if (allYears.length && !allYears.includes(yearSel) && yearly.length) {
    // keep controlled if data loads later — handled via effect below would cause set during render, so just default
  }
  function downloadYearCSV() {
    if (!yearData) return;
    const rows = [["Month","Income"],["January",yearData.byMonth[0]],["February",yearData.byMonth[1]],["March",yearData.byMonth[2]],["April",yearData.byMonth[3]],["May",yearData.byMonth[4]],["June",yearData.byMonth[5]],["July",yearData.byMonth[6]],["August",yearData.byMonth[7]],["September",yearData.byMonth[8]],["October",yearData.byMonth[9]],["November",yearData.byMonth[10]],["December",yearData.byMonth[11]]];
    downloadFile(`yearly-income-${yearData.year}.csv`, toCSV(rows), "text/csv;charset=utf-8;");
  }

  // Business start — first year the business accepted rentals
  // = earliest of (first paid rent date, earliest tenant move-in, incl. previous renters). Report runs Jan of that year → today.
  const businessStart = useMemo(() => {
    let firstPaid = null;
    history.forEach(h => { if (h.paidDate && (!firstPaid || h.paidDate < firstPaid)) firstPaid = h.paidDate; });
    let firstMoveIn = null;
    tenants.forEach(t => { if (t.moveInDate && (!firstMoveIn || t.moveInDate < firstMoveIn)) firstMoveIn = t.moveInDate; });
    const first = [firstPaid, firstMoveIn].filter(Boolean).sort()[0] || null;
    const startYear = first ? Number(String(first).slice(0, 4)) : new Date().getFullYear();
    return { firstDate: first, startYear, firstPaid };
  }, [history, tenants]);
  const thisYear = new Date().getFullYear();
  const [reportFrom, setReportFrom] = useState(null); // null = business start
  const [reportTo, setReportTo] = useState(null);     // null = this year
  const [showFullReport, setShowFullReport] = useState(false);
  const repFrom = reportFrom ?? businessStart.startYear;
  const repTo = reportTo ?? thisYear;
  const reportHistory = useMemo(() => {
    return history
      .filter(h => {
        const yr = h.paidDate ? Number(String(h.paidDate).slice(0, 4)) : null;
        return yr && yr >= repFrom && yr <= repTo;
      })
      .slice()
      .sort((a, b) => (a.paidDate || "").localeCompare(b.paidDate || "")); // oldest first for history print
  }, [history, repFrom, repTo]);
  const reportYears = useMemo(() => yearly.filter(yy => yy.year >= repFrom && yy.year <= repTo).sort((a, b) => a.year - b.year), [yearly, repFrom, repTo]);
  const reportTenantTotals = useMemo(() => {
    const map = {};
    reportHistory.forEach(h => { map[h.tenantName] = (map[h.tenantName] || 0) + (Number(h.amountPaid) || 0); });
    return Object.entries(map).sort((a, b) => b[1] - a[1]);
  }, [reportHistory]);
  const reportTotal = reportHistory.reduce((s, h) => s + (Number(h.amountPaid) || 0), 0);
  const yearOptions = useMemo(() => {
    const arr = [];
    for (let yr = businessStart.startYear; yr <= thisYear; yr++) arr.push(yr);
    return arr.reverse();
  }, [businessStart.startYear, thisYear]);
  function downloadFullHistoryCSV() {
    const rows = [["Date paid", "Tenant", "Room", "Period", "Amount paid", "Method", "Notes"]];
    reportHistory.forEach(h => rows.push([h.paidDate, h.tenantName, h.room, h.periodLabel, Number(h.amountPaid).toFixed(2), h.paymentMethod || "", h.notes || ""]));
    downloadFile(`beda-rooms-history-${repFrom}-${repTo}.csv`, toCSV(rows), "text/csv;charset=utf-8;");
  }

  return (
    <div>
      <h1 className="rlm-h1">Dashboard</h1>
      <p className="rlm-sub">{MONTHS[m - 1]} {y} at a glance • {pwaHint()}</p>
      <div className="rlm-search" style={{ position:"relative" }}>
        <Search size={14} style={{ position:"absolute", left:10, top:"50%", transform:"translateY(-50%)", color:"#5b6663" }}/>
        <input className="rlm-input" style={{ paddingLeft:30 }} placeholder="Search tenants, rooms, IDs…" value={query} onChange={e=>setQuery(e.target.value)} aria-label="Search dashboard" />
      </div>

      <div className="rlm-grid-stats">
        <div className="rlm-card"><div className="rlm-stat-label">Active tenants</div><div className="rlm-stat-value">{actives.length}</div>{tenants.length !== actives.length && <div style={{ fontSize: 11, color: "#5b6663" }}>+ {tenants.length - actives.length} previous (history)</div>}</div>
        <div className="rlm-card"><div className="rlm-stat-label">Collected this month</div><div className="rlm-stat-value" style={{ color: "var(--green)" }}>{formatMoney(collected, settings.currency)}</div></div>
        <div className="rlm-card"><div className="rlm-stat-label">Overdue</div><div className="rlm-stat-value" style={{ color: overdueCount ? "var(--rust)" : "inherit" }}>{overdueCount} bill{overdueCount === 1 ? "" : "s"}</div></div>
        <div className="rlm-card"><div className="rlm-stat-label">Overdue amount</div><div className="rlm-stat-value" style={{ color: overdueTotal ? "var(--rust)" : "inherit" }}>{formatMoney(overdueTotal, settings.currency)}</div></div>
      </div>

      <RenterIntakeCard showToast={showToast} />

      <div className="rlm-card">
        {tenants.length === 0 ? (
          <div style={{ textAlign: "center", padding: "24px 0" }}>
            <p style={{ marginBottom: 14 }}>No tenants yet. Add your first tenant to start tracking rent.</p>
            <button className="rlm-btn rlm-btn-primary" onClick={onGoTenants}><Plus size={15} /> Add a tenant</button>
          </div>
        ) : filteredRows.length===0 ? (
          <p style={{ textAlign:"center", padding:"20px 0", color:"#5b6663" }}>No tenants match "{query}"</p>
        ) : (
          <table className="rlm-table">
            <thead><tr><th>Tenant</th><th>Rent + charges</th><th>This period's due</th><th>Status</th></tr></thead>
            <tbody>
              {filteredRows.map(({ tenant, half, info }) => (
                <tr key={tenant.id + (half || "")}>
                  <td>{tenant.name}{tenant.room && <span style={{ fontSize: 12, color: "#5b6663" }}> — {tenant.room}</span>}{half && <span style={{ fontSize: 12, color: "#5b6663" }}> ({halfLabel(half)})</span>}</td>
                  <td className="rlm-mono">{formatMoney(info.subtotal, settings.currency)}</td>
                  <td className="rlm-mono">{formatMoney(info.total, settings.currency)}{info.interest > 0 && <span style={{ color: "var(--rust)", fontSize: 12 }}> (+1%/day × {info.daysLate}d late)</span>}</td>
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{
                        fontSize: 12, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.04em",
                        color: info.status === "paid" ? "var(--green)" : info.status === "overdue" ? "var(--rust)" : "var(--brass)"
                      }}>{info.status}</span>
                      {info.paymentMethod && (
                        <span style={{ fontSize: 10, background: '#f0e4cc', padding: '2px 6px', borderRadius: 4, fontFamily: 'var(--font-mono)', color: '#ad8a4e' }}>
                          {info.paymentMethod}
                        </span>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {tenants.length > 0 && (
        <div className="rlm-card" style={{ marginTop: 16 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 10, marginBottom: 12 }}>
            <h2 style={{ margin: 0, fontSize: 16 }}>Payment history {query && `— filtered: ${filteredHistory.length}`}</h2>
            {filteredHistory.length > 0 && (
              <button className="rlm-btn rlm-btn-ghost" onClick={downloadHistoryCSV}><Download size={14} /> Download history (CSV)</button>
            )}
          </div>
          {filteredHistory.length === 0 ? (
            <p style={{ fontSize: 13, color: "#5b6663" }}>{query ? `No payments match "${query}"` : "No payments recorded yet. Once you mark periods as paid, every payment will show up here."}</p>
          ) : (
            <table className="rlm-table">
<thead><tr><th>Date paid</th><th>Tenant</th><th>Period</th><th>Amount paid</th><th>Method</th></tr></thead>
               <tbody>
                 {filteredHistory.map((h, i) => (
                   <tr key={h.tenantId + h.periodLabel + i}>
                     <td className="rlm-mono">{formatDate(h.paidDate)}</td>
                     <td>{h.tenantName}{h.room && <span style={{ fontSize: 12, color: "#5b6663" }}> — {h.room}</span>}</td>
                     <td>{h.periodLabel}</td>
                     <td className="rlm-mono">{formatMoney(h.amountPaid, settings.currency)}</td>
                     <td>{h.paymentMethod ? <span style={{ fontSize: 10, background: '#f0e4cc', padding: '2px 6px', borderRadius: 4, fontFamily: 'var(--font-mono)', color: '#ad8a4e' }}>{h.paymentMethod}</span> : '—'}</td>
                   </tr>
                 ))}
               </tbody>
            </table>
          )}
        </div>
      )}

      {/* Monthly Income Summary — all renters on BeDa rooms (formal proof of income) */}
      <MonthlyIncomeSummary history={history} tenants={tenants} settings={settings} defaultYear={y} defaultMonth={m} />

      {/* Yearly Income — owner summary */}
      <div className="rlm-card" style={{ marginTop: 16, borderColor: yearly.length ? "var(--ink)" : undefined }}>
        <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", flexWrap:"wrap", gap:10, marginBottom:12 }}>
          <h2 style={{ margin:0, fontSize:16 }}>Yearly Income — Owner Summary</h2>
          <div style={{ display:"flex", gap:8, alignItems:"center", flexWrap:"wrap" }}>
            <select className="rlm-select" style={{ minWidth:110 }} value={yearSel} onChange={e=>setYearSel(Number(e.target.value))}>
              {[...new Set([...allYears, new Date().getFullYear()])].sort((a,b)=>b-a).map(yr=> <option key={yr} value={yr}>{yr}</option>)}
            </select>
            {yearData && <button className="rlm-btn rlm-btn-ghost" style={{ padding:"6px 10px" }} onClick={downloadYearCSV}><Download size={14}/> Year CSV</button>}
            <button className="rlm-btn rlm-btn-ghost" style={{ padding:"6px 10px" }} onClick={()=>window.print()}><Printer size={14}/> Print</button>
          </div>
        </div>
        {yearly.length === 0 ? (
          <p style={{ fontSize:13, color:"#5b6663" }}>No paid rent yet — yearly totals will appear here once you mark periods as Paid. This summary is owner-only.</p>
        ) : (
          <>
            <div className="rlm-grid-stats" style={{ marginBottom:12 }}>
              <div className="rlm-card" style={{ background:"#F4F1E7" }}><div className="rlm-stat-label">{yearData ? yearData.year : yearSel} total</div><div className="rlm-stat-value" style={{ color:"var(--green)" }}>{yearData ? formatMoney(yearData.total, settings.currency) : formatMoney(0, settings.currency)}</div><div style={{ fontSize:11, color:"#5b6663" }}>{yearData ? `${yearData.count} payment(s) • avg ${formatMoney(yearData.total/12, settings.currency)}/mo` : "—"}</div></div>
              <div className="rlm-card"><div className="rlm-stat-label">All-time total</div><div className="rlm-stat-value">{formatMoney(yearly.reduce((s,x)=>s+x.total,0), settings.currency)}</div><div style={{ fontSize:11, color:"#5b6663" }}>{yearly.reduce((s,x)=>s+x.count,0)} payments across {yearly.length} year(s)</div></div>
              <div className="rlm-card"><div className="rlm-stat-label">Best month ({yearData?.year || ""})</div><div className="rlm-stat-value">{yearData ? `${MONTHS[yearData.byMonth.indexOf(Math.max(...yearData.byMonth))]?.slice(0,3)} — ${formatMoney(Math.max(...yearData.byMonth), settings.currency)}` : "—"}</div></div>
            </div>
            {yearData ? (
              <>
                <div style={{ overflowX:"auto", marginBottom:12 }}>
                  <div style={{ display:"flex", alignItems:"flex-end", gap:6, height:90, minWidth: 520, padding:"8px 0" }}>
                    {yearData.byMonth.map((v,i)=>{
                      const max = Math.max(...yearData.byMonth, 1);
                      const h = Math.round((v/max)*72);
                      return (
                        <div key={i} style={{ flex:1, display:"flex", flexDirection:"column", alignItems:"center", gap:4 }}>
                          <div title={`${MONTHS[i]}: ${formatMoney(v, settings.currency)}`} style={{ width:"100%", height: h, background: v ? "var(--ink)" : "#E8E6E0", borderRadius:4, minHeight:4 }} />
                          <span style={{ fontSize:10, color:"#5b6663" }}>{MONTHS[i].slice(0,3)}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
                <table className="rlm-table" style={{ marginBottom:10 }}>
                  <thead><tr><th>Month</th><th style={{ textAlign:"right" }}>Income</th><th style={{ textAlign:"right" }}>Share</th></tr></thead>
                  <tbody>
                    {yearData.byMonth.map((v,i)=> (
                      <tr key={i} style={{ opacity: v ? 1 : 0.5 }}><td>{MONTHS[i]}</td><td className="rlm-mono" style={{ textAlign:"right" }}>{formatMoney(v, settings.currency)}</td><td style={{ textAlign:"right", fontSize:12, color:"#5b6663" }}>{yearData.total ? `${((v/yearData.total)*100).toFixed(1)}%` : "—"}</td></tr>
                    ))}
                    <tr style={{ fontWeight:700, background:"#F4F1E7" }}><td>Total {yearData.year}</td><td className="rlm-mono" style={{ textAlign:"right" }}>{formatMoney(yearData.total, settings.currency)}</td><td></td></tr>
                  </tbody>
                </table>
                <div style={{ fontSize:12, color:"#5b6663", marginBottom:8 }}>By tenant ({yearData.year}):</div>
                <div style={{ display:"flex", flexWrap:"wrap", gap:8, marginBottom:8 }}>
                  {Object.entries(yearData.byTenant).sort((a,b)=>b[1]-a[1]).map(([name, amt])=> (
                    <span key={name} style={{ background:"white", border:"1px solid var(--line)", borderRadius:20, padding:"4px 10px", fontSize:12 }}>{name} — <span className="rlm-mono" style={{ fontWeight:600 }}>{formatMoney(amt, settings.currency)}</span></span>
                  ))}
                </div>
                <table className="rlm-table">
                  <thead><tr><th>Year</th><th>Payments</th><th style={{ textAlign:"right" }}>Total income</th></tr></thead>
                  <tbody>
                    {yearly.map(y=> (
                      <tr key={y.year} style={{ background: y.year===yearData.year ? "#F4F1E7" : "transparent", fontWeight: y.year===yearData.year ? 600 : 400 }}>
                        <td>{y.year}</td><td>{y.count}</td><td className="rlm-mono" style={{ textAlign:"right" }}>{formatMoney(y.total, settings.currency)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            ) : (
              <p style={{ fontSize:13, color:"#5b6663" }}>No income for {yearSel} yet.</p>
            )}
          </>
        )}
      </div>

      {/* Full history report — from business start (first accepted rental) */}
      <div className="rlm-card no-print" style={{ marginTop: 16, borderColor: "var(--brass)" }}>
        <h2 style={{ margin: "0 0 4px", fontSize: 16 }}>Full History Report — Since Day One</h2>
        <p style={{ fontSize: 12, color: "#5b6663", margin: "0 0 12px" }}>
          {businessStart.firstDate
            ? <>Business first accepted rentals on <strong>{formatDate(businessStart.firstDate)}</strong> — report runs January {businessStart.startYear} → today. Adjust range if needed.</>
            : <>No rentals recorded yet — report will start from January {businessStart.startYear} once you mark the first payment paid.</>}
        </p>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end", marginBottom: 12 }}>
          <div className="rlm-field" style={{ marginBottom: 0, minWidth: 120 }}>
            <label className="rlm-label">From year</label>
            <select className="rlm-select" value={repFrom} onChange={e => setReportFrom(Number(e.target.value))}>
              {yearOptions.map(yr => <option key={yr} value={yr}>{yr}</option>)}
            </select>
          </div>
          <div className="rlm-field" style={{ marginBottom: 0, minWidth: 120 }}>
            <label className="rlm-label">To year</label>
            <select className="rlm-select" value={repTo} onChange={e => setReportTo(Number(e.target.value))}>
              {yearOptions.map(yr => <option key={yr} value={yr}>{yr}</option>)}
            </select>
          </div>
          <button className="rlm-btn rlm-btn-ghost" onClick={() => { setReportFrom(null); setReportTo(null); }}>Reset to day one</button>
          <span style={{ fontSize: 12, color: "#5b6663" }}>{reportHistory.length} payment(s) • {formatMoney(reportTotal, settings.currency)}</span>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button className="rlm-btn rlm-btn-ghost" onClick={() => setShowFullReport(s => !s)}>{showFullReport ? "Hide preview" : "Preview report"}</button>
          {reportHistory.length > 0 && <button className="rlm-btn rlm-btn-ghost" onClick={downloadFullHistoryCSV}><Download size={14} /> History CSV ({repFrom}–{repTo})</button>}
          <button
            className="rlm-btn rlm-btn-primary"
            disabled={reportHistory.length === 0}
            onClick={() => { setShowFullReport(true); setTimeout(() => window.print(), 150); }}
          >
            <Printer size={14} /> Print history {repFrom}–{repTo}
          </button>
        </div>
      </div>

      {/* Printable full-history report (prints via window.print; hidden until previewed) */}
      {showFullReport && (
        <div className="rlm-printable rlm-card" style={{ marginTop: 16, maxWidth: 800 }}>
          <div style={{ textAlign: "center", marginBottom: 12 }}>
            <div style={{ fontSize: 11, letterSpacing: "0.12em", textTransform: "uppercase", color: "#5b6663" }}>BeDa Rooms</div>
            <div style={{ fontFamily: "var(--font-display)", fontSize: 20, fontWeight: 800 }}>Rental History Report</div>
            <div style={{ fontSize: 12, color: "#5b6663" }}>
              January {repFrom} – December {repTo}
              {businessStart.firstPaid ? ` • First rent accepted ${formatDate(businessStart.firstPaid)}` : ""}
              {" • "}Generated {formatDate(todayISO())}
            </div>
            {settings.landlordName && <div style={{ fontSize: 12 }}>Landlord: {settings.landlordName}{settings.landlordContact ? ` • ${settings.landlordContact}` : ""}{settings.tin ? ` • TIN: ${settings.tin}` : ""}</div>}
          </div>
          <div style={{ display: "flex", gap: 16, flexWrap: "wrap", marginBottom: 12, fontSize: 13 }}>
            <div><span className="rlm-label">Total collected</span><br /><strong className="rlm-mono" style={{ fontSize: 16 }}>{formatMoney(reportTotal, settings.currency)}</strong></div>
            <div><span className="rlm-label">Payments</span><br /><strong>{reportHistory.length}</strong></div>
            <div><span className="rlm-label">Period</span><br /><strong>{repFrom}–{repTo}</strong></div>
          </div>
          {reportYears.length > 0 && (
            <>
              <h3 style={{ fontSize: 14, margin: "14px 0 6px" }}>Yearly totals</h3>
              <table className="rlm-table">
                <thead><tr><th>Year</th><th>Payments</th><th style={{ textAlign: "right" }}>Total</th></tr></thead>
                <tbody>
                  {reportYears.map(yy => (
                    <tr key={yy.year}><td>{yy.year}</td><td>{yy.count}</td><td className="rlm-mono" style={{ textAlign: "right" }}>{formatMoney(yy.total, settings.currency)}</td></tr>
                  ))}
                  <tr style={{ fontWeight: 700, background: "#F4F1E7" }}><td>Total {repFrom}–{repTo}</td><td>{reportHistory.length}</td><td className="rlm-mono" style={{ textAlign: "right" }}>{formatMoney(reportTotal, settings.currency)}</td></tr>
                </tbody>
              </table>
            </>
          )}
          {reportTenantTotals.length > 0 && (
            <>
              <h3 style={{ fontSize: 14, margin: "14px 0 6px" }}>By tenant ({repFrom}–{repTo})</h3>
              <table className="rlm-table">
                <thead><tr><th>Tenant</th><th style={{ textAlign: "right" }}>Total paid</th></tr></thead>
                <tbody>
                  {reportTenantTotals.map(([name, amt]) => (
                    <tr key={name}><td>{name}</td><td className="rlm-mono" style={{ textAlign: "right" }}>{formatMoney(amt, settings.currency)}</td></tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
          <h3 style={{ fontSize: 14, margin: "14px 0 6px" }}>All payments (oldest first)</h3>
          {reportHistory.length === 0 ? (
            <p style={{ fontSize: 13, color: "#5b6663" }}>No payments in this range.</p>
          ) : (
            <table className="rlm-table" style={{ fontSize: 12 }}>
              <thead><tr><th>Date paid</th><th>Tenant</th><th>Period</th><th style={{ textAlign: "right" }}>Amount</th><th>Method</th></tr></thead>
              <tbody>
                {reportHistory.map((h, i) => (
                  <tr key={h.tenantId + h.periodLabel + i}>
                    <td className="rlm-mono">{formatDate(h.paidDate)}</td>
                    <td>{h.tenantName}{h.room ? ` — ${h.room}` : ""}</td>
                    <td>{h.periodLabel}</td>
                    <td className="rlm-mono" style={{ textAlign: "right" }}>{formatMoney(h.amountPaid, settings.currency)}</td>
                    <td style={{ fontSize: 11 }}>{h.paymentMethod || "—"}</td>
                  </tr>
                ))}
                <tr style={{ fontWeight: 700, background: "#F4F1E7" }}><td colSpan={3}>Total</td><td className="rlm-mono" style={{ textAlign: "right" }}>{formatMoney(reportTotal, settings.currency)}</td><td /></tr>
              </tbody>
            </table>
          )}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 40, marginTop: 40, fontSize: 12 }}>
            <div style={{ borderTop: "1px solid var(--ink)", paddingTop: 6, textAlign: "center" }}>{settings.landlordName || "Landlord"}<div style={{ fontSize: 10, color: "#5b6663" }}>Prepared by (Landlord)</div></div>
            <div style={{ borderTop: "1px solid var(--ink)", paddingTop: 6, textAlign: "center" }}><div style={{ fontSize: 10, color: "#5b6663" }}>Date received / Signature</div></div>
          </div>
          <div className="no-print" style={{ display: "flex", gap: 8, marginTop: 16, flexWrap: "wrap" }}>
            <button className="rlm-btn rlm-btn-primary" onClick={() => window.print()}><Printer size={14} /> Print / Save as PDF</button>
            <button className="rlm-btn rlm-btn-ghost" onClick={() => setShowFullReport(false)}>Close preview</button>
          </div>
        </div>
      )}
    </div>
  );
}
function pwaHint(){ return "Offline-ready PWA"; }

// Monthly income summary across ALL renters on file (active + previous) —
// cash-basis by paid date. Printable as formal proof of rental income.
function MonthlyIncomeSummary({ history, tenants, settings, defaultYear, defaultMonth }) {
  const [incYear, setIncYear] = useState(defaultYear);
  const [incMonth, setIncMonth] = useState(defaultMonth);
  const [showPrint, setShowPrint] = useState(false);
  const prefix = `${incYear}-${pad2(incMonth)}`;
  const monthRows = useMemo(() => (history || []).filter(h => String(h.paidDate || "").slice(0, 7) === prefix).slice().sort((a, b) => (a.paidDate || "").localeCompare(b.paidDate || "")), [history, prefix]);
  const monthTotal = monthRows.reduce((s, h) => s + (Number(h.amountPaid) || 0), 0);
  const byTenant = useMemo(() => {
    const map = {};
    monthRows.forEach(h => {
      const k = h.tenantName || "—";
      if (!map[k]) map[k] = { name: k, room: h.room || "", total: 0, count: 0, methods: {} };
      map[k].total += Number(h.amountPaid) || 0;
      map[k].count += 1;
      const mt = normalizeMethod(h.paymentMethod || "Cash");
      map[k].methods[mt] = (map[k].methods[mt] || 0) + (Number(h.amountPaid) || 0);
    });
    return Object.values(map).sort((a, b) => b.total - a.total);
  }, [monthRows]);
  const byMethod = useMemo(() => {
    const map = {};
    monthRows.forEach(h => {
      const mt = normalizeMethod(h.paymentMethod || "Cash");
      map[mt] = (map[mt] || 0) + (Number(h.amountPaid) || 0);
    });
    return Object.entries(map).sort((a, b) => b[1] - a[1]);
  }, [monthRows]);
  const yearOpts = useMemo(() => {
    const yrs = new Set((history || []).map(h => Number(String(h.paidDate || "").slice(0, 4))).filter(Boolean));
    yrs.add(new Date().getFullYear());
    tenants.forEach(t => {
      if (t.moveInDate) yrs.add(Number(String(t.moveInDate).slice(0, 4)));
      if (t.moveOutDate) yrs.add(Number(String(t.moveOutDate).slice(0, 4)));
    });
    return [...yrs].sort((a, b) => b - a);
  }, [history, tenants]);
  function downloadMonthCSV() {
    const rows = [["Date paid", "Tenant", "Room", "Period", "Amount paid", "Method", "Notes"]];
    monthRows.forEach(h => rows.push([h.paidDate, h.tenantName, h.room, h.periodLabel, Number(h.amountPaid).toFixed(2), normalizeMethod(h.paymentMethod || ""), h.notes || ""]));
    rows.push(["", "", "", "TOTAL", monthTotal.toFixed(2), "", ""]);
    downloadFile(`beda-monthly-income-${prefix}.csv`, toCSV(rows), "text/csv;charset=utf-8;");
  }
  return (
    <div className="rlm-card" style={{ marginTop: 16, borderColor: "var(--ink)" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: 4 }}>
        <h2 style={{ margin: 0, fontSize: 16 }}>Monthly Income Summary — All Renters</h2>
        <div className="no-print" style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <select className="rlm-select" style={{ minWidth: 120 }} value={incMonth} onChange={e => setIncMonth(Number(e.target.value))} aria-label="Month">
            {MONTHS.map((mm, i) => <option key={mm} value={i + 1}>{mm}</option>)}
          </select>
          <select className="rlm-select" style={{ minWidth: 100 }} value={incYear} onChange={e => setIncYear(Number(e.target.value))} aria-label="Year">
            {yearOpts.map(yr => <option key={yr} value={yr}>{yr}</option>)}
          </select>
          {monthRows.length > 0 && <button className="rlm-btn rlm-btn-ghost" style={{ padding: "6px 10px" }} onClick={downloadMonthCSV}><Download size={14} /> Month CSV</button>}
          <button className="rlm-btn rlm-btn-ghost" style={{ padding: "6px 10px" }} onClick={() => setShowPrint(s => !s)}>{showPrint ? "Hide proof" : "Preview proof"}</button>
          <button className="rlm-btn rlm-btn-primary" style={{ padding: "6px 12px" }} disabled={monthRows.length === 0} onClick={() => { setShowPrint(true); setTimeout(() => window.print(), 150); }}><Printer size={14} /> Print proof</button>
        </div>
      </div>
      <p style={{ fontSize: 12, color: "#5b6663", margin: "0 0 12px" }}>
        {MONTHS[incMonth - 1]} {incYear} • cash-basis by <strong>date paid</strong> • includes active + previous renters • {monthRows.length} payment(s) • formal income reference for BeDa Rooms{settings.tin ? ` • TIN ${settings.tin}` : ""}.
      </p>
      {monthRows.length === 0 ? (
        <p style={{ fontSize: 13, color: "#5b6663" }}>No paid rent recorded for {MONTHS[incMonth - 1]} {incYear} yet. Mark periods as Paid (choose Cash/GCash…) and they appear here.</p>
      ) : (
        <>
          <div className="rlm-grid-stats" style={{ marginBottom: 12 }}>
            <div className="rlm-card" style={{ background: "#F4F1E7" }}><div className="rlm-stat-label">{MONTHS[incMonth - 1].slice(0, 3)} {incYear} collected</div><div className="rlm-stat-value" style={{ color: "var(--green)" }}>{formatMoney(monthTotal, settings.currency)}</div><div style={{ fontSize: 11, color: "#5b6663" }}>{monthRows.length} payment(s) from {byTenant.length} renter(s)</div></div>
            <div className="rlm-card"><div className="rlm-stat-label">GCash in</div><div className="rlm-stat-value">{formatMoney(byMethod.find(([k]) => k === "GCash")?.[1] || 0, settings.currency)}</div><div style={{ fontSize: 11, color: "#5b6663" }}>paid through GCash</div></div>
            <div className="rlm-card"><div className="rlm-stat-label">Cash & others</div><div className="rlm-stat-value">{formatMoney(byMethod.filter(([k]) => k !== "GCash").reduce((s, [, v]) => s + v, 0), settings.currency)}</div><div style={{ fontSize: 11, color: "#5b6663" }}>{byMethod.filter(([k]) => k !== "GCash").map(([k]) => k).join(", ") || "—"}</div></div>
          </div>
          <table className="rlm-table" style={{ marginBottom: 10 }}>
            <thead><tr><th>Renter (all rooms)</th><th>Period(s)</th><th style={{ textAlign: "right" }}>Payments</th><th style={{ textAlign: "right" }}>Total</th><th>Method(s)</th></tr></thead>
            <tbody>
              {byTenant.map(t => (
                <tr key={t.name}><td>{t.name}{t.room && <span style={{ fontSize: 12, color: "#5b6663" }}> — {t.room}</span>}</td><td style={{ fontSize: 12 }}>{monthRows.filter(r => r.tenantName === t.name).map(r => r.periodLabel).join("; ")}</td><td className="rlm-mono" style={{ textAlign: "right" }}>{t.count}</td><td className="rlm-mono" style={{ textAlign: "right", fontWeight: 600 }}>{formatMoney(t.total, settings.currency)}</td><td style={{ fontSize: 12 }}>{Object.entries(t.methods).map(([k, v]) => `${k} ${formatMoney(v, settings.currency)}`).join(" · ")}</td></tr>
              ))}
              <tr style={{ fontWeight: 700, background: "#F4F1E7" }}><td>Total {MONTHS[incMonth - 1]} {incYear}</td><td></td><td className="rlm-mono" style={{ textAlign: "right" }}>{monthRows.length}</td><td className="rlm-mono" style={{ textAlign: "right" }}>{formatMoney(monthTotal, settings.currency)}</td><td></td></tr>
            </tbody>
          </table>
          <div style={{ fontSize: 12, color: "#5b6663", marginBottom: 4 }}>By payment method:</div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 8 }}>
            {byMethod.map(([k, v]) => <span key={k} style={{ background: "white", border: "1px solid var(--line)", borderRadius: 20, padding: "4px 10px", fontSize: 12 }}>{k} — <span className="rlm-mono" style={{ fontWeight: 600 }}>{formatMoney(v, settings.currency)}</span></span>)}
          </div>
        </>
      )}
      {showPrint && monthRows.length > 0 && (
        <div className="rlm-printable rlm-card" style={{ marginTop: 12, maxWidth: 800, border: "2px solid var(--ink)" }}>
          <div style={{ textAlign: "center", marginBottom: 12 }}>
            <div style={{ fontSize: 11, letterSpacing: "0.12em", textTransform: "uppercase", color: "#5b6663" }}>BeDa Rooms</div>
            <div style={{ fontFamily: "var(--font-display)", fontSize: 20, fontWeight: 800 }}>Monthly Income Summary</div>
            <div style={{ fontSize: 12, color: "#5b6663" }}>{MONTHS[incMonth - 1]} {incYear} • Generated {formatDate(todayISO())}</div>
            {(settings.landlordName || settings.landlordAddress || settings.tin) && <div style={{ fontSize: 12 }}>{settings.landlordName || ""}{settings.landlordAddress ? ` • ${settings.landlordAddress}` : ""}{settings.landlordContact ? ` • ${settings.landlordContact}` : ""}{settings.tin ? ` • TIN: ${settings.tin}` : ""}</div>}
          </div>
          <div style={{ display: "flex", gap: 16, flexWrap: "wrap", marginBottom: 12, fontSize: 13 }}>
            <div><span className="rlm-label">Total collected</span><br /><strong className="rlm-mono" style={{ fontSize: 16 }}>{formatMoney(monthTotal, settings.currency)}</strong></div>
            <div><span className="rlm-label">Payments</span><br /><strong>{monthRows.length}</strong></div>
            <div><span className="rlm-label">Renters</span><br /><strong>{byTenant.length}</strong></div>
            <div><span className="rlm-label">In words</span><br /><span style={{ fontStyle: "italic" }}>{pesoWords(monthTotal, settings.currency)}.</span></div>
          </div>
          <table className="rlm-table" style={{ fontSize: 12 }}>
            <thead><tr><th>Date paid</th><th>Renter</th><th>Period</th><th style={{ textAlign: "right" }}>Amount</th><th>Method</th></tr></thead>
            <tbody>
              {monthRows.map((h, i) => (
                <tr key={h.tenantId + h.periodLabel + i}><td className="rlm-mono">{formatDate(h.paidDate)}</td><td>{h.tenantName}{h.room ? ` — ${h.room}` : ""}</td><td>{h.periodLabel}</td><td className="rlm-mono" style={{ textAlign: "right" }}>{formatMoney(h.amountPaid, settings.currency)}</td><td>{normalizeMethod(h.paymentMethod || "—")}</td></tr>
              ))}
              <tr style={{ fontWeight: 700, background: "#F4F1E7" }}><td colSpan={3}>Total</td><td className="rlm-mono" style={{ textAlign: "right" }}>{formatMoney(monthTotal, settings.currency)}</td><td /></tr>
            </tbody>
          </table>
          <p style={{ fontSize: 11, color: "#5b6663", marginTop: 10 }}>This summary is a system-generated record of rent actually received (by date paid) across all BeDa rooms for {MONTHS[incMonth - 1]} {incYear}, including previous renters. Cash-basis. Keep with Official Receipts as proof of income.</p>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 40, marginTop: 36, fontSize: 12 }}>
            <div style={{ borderTop: "1px solid var(--ink)", paddingTop: 6, textAlign: "center" }}>{settings.landlordName || "Landlord"}<div style={{ fontSize: 10, color: "#5b6663" }}>Prepared / Certified by (Landlord)</div></div>
            <div style={{ borderTop: "1px solid var(--ink)", paddingTop: 6, textAlign: "center" }}><div style={{ fontSize: 10, color: "#5b6663" }}>Date / Signature</div></div>
          </div>
          <div className="no-print" style={{ display: "flex", gap: 8, marginTop: 16, flexWrap: "wrap" }}>
            <button className="rlm-btn rlm-btn-primary" onClick={() => window.print()}><Printer size={14} /> Print / Save as PDF</button>
            <button className="rlm-btn rlm-btn-ghost" onClick={() => setShowPrint(false)}>Close preview</button>
          </div>
        </div>
      )}
    </div>
  );
}

function IdThumb({ path }) {
  const url = useIdImageUrl(path || "");
  if (!path) return <span style={{ color: "#999" }}>—</span>;
  if (!url) return <span style={{ fontSize: 11, color: "#5b6663" }}>…</span>;
  return (
    <a href={url} target="_blank" rel="noreferrer" title="Open ID photo">
      <img src={url} alt="ID" style={{ width: 44, height: 30, objectFit: "cover", borderRadius: 4, border: "1px solid var(--line)", verticalAlign: "middle" }} />
    </a>
  );
}

// ID verification block for printouts (Contract / Invoice / Official Receipt)
// Shows ID type + number + photo from backend Storage. Photo hidden on screen if not loaded yet,
// but prints once the signed URL resolves.
function PrintIdBlock({ tenant, compact = false }) {
  const url = useIdImageUrl(tenant?.idImagePath || "");
  const hasId = tenant?.idType || tenant?.idNumber || tenant?.idImagePath;
  if (!hasId) return null;
  if (compact) {
    return (
      <div style={{ fontSize: 12, marginTop: 4 }}>
        {tenant.idType || tenant.idNumber ? (
          <span>ID on file: <strong>{tenant.idType || "ID"}</strong>{tenant.idNumber ? ` — ${tenant.idNumber}` : ""}</span>
        ) : null}
        {url && (
          <img src={url} alt="ID on file" style={{ display: "block", marginTop: 6, width: 180, borderRadius: 4, border: "1px solid var(--line)" }} />
        )}
      </div>
    );
  }
  return (
    <div style={{ border: "1px solid var(--line)", borderRadius: 6, padding: "10px 12px", marginTop: 16, fontSize: 13, breakInside: "avoid" }}>
      <div style={{ fontWeight: 700, marginBottom: 6 }}>Tenant ID on file</div>
      <div style={{ display: "flex", gap: 14, alignItems: "flex-start", flexWrap: "wrap" }}>
        <div>
          <div><span className="rlm-label">ID type</span> {tenant.idType || "—"}</div>
          <div><span className="rlm-label">ID number</span> <span className="rlm-mono">{tenant.idNumber || "—"}</span></div>
          <div style={{ fontSize: 11, color: "#5b6663", marginTop: 4 }}>Verified against photo on file with landlord.</div>
        </div>
        {url ? (
          <img src={url} alt={`${tenant.name} valid ID`} style={{ width: 220, maxWidth: "100%", borderRadius: 6, border: "1px solid var(--line)", objectFit: "contain", background: "#fff" }} />
        ) : tenant.idImagePath ? (
          <span className="no-print" style={{ fontSize: 11, color: "#5b6663" }}>Loading ID photo… (connect online to print photo)</span>
        ) : null}
      </div>
    </div>
  );
}

function TenantsTab({ tenants, tenantForm, setTenantForm, saveTenant, settings, confirmDeleteId, setConfirmDeleteId, deleteTenant }) {
  const [query, setQuery] = useState("");
  const [filterMonth, setFilterMonth] = useState("");
  const [filterYear, setFilterYear] = useState("");
  const moveInYears = useMemo(() => {
    const s = new Set();
    tenants.forEach(t => { if (t.moveInDate) s.add(Number(String(t.moveInDate).slice(0, 4))); });
    return [...s].filter(y => y > 0).sort((a, b) => b - a);
  }, [tenants]);
  const matches = (t)=>{
    if (filterMonth !== "" && t.moveInDate) {
      if (Number(String(t.moveInDate).slice(5, 7)) !== Number(filterMonth)) return false;
    }
    if (filterYear !== "" && t.moveInDate) {
      if (Number(String(t.moveInDate).slice(0, 4)) !== Number(filterYear)) return false;
    }
    if(!query.trim()) return true;
    const q=query.toLowerCase();
    return t.name.toLowerCase().includes(q) || (t.room||"").toLowerCase().includes(q) || (t.idNumber||"").toLowerCase().includes(q) || (t.address||"").toLowerCase().includes(q) || (t.email||"").toLowerCase().includes(q);
  };
  const actives = tenants.filter(t => !isArchivedTenant(t) && matches(t));
  const previous = tenants.filter(t => isArchivedTenant(t) && matches(t));
  const markMovedOut = (t) => {
    const mo = t.moveOutDate && t.moveOutDate >= (t.moveInDate || "") ? t.moveOutDate : todayISO();
    saveTenant({ ...t, status: "moved-out", moveOutDate: mo }, { silent: false });
  };
  const restoreActive = (t) => {
    const updated = { ...t, status: "active" };
    delete updated.moveOutDate;
    saveTenant(updated, { silent: false });
  };
  const row = (t) => (
    <tr key={t.id}>
      <td style={{ fontWeight: 600 }}>{t.room || "—"}</td>
      <td>{t.name}<div style={{ fontSize: 11, color: "#5b6663" }}>In: {formatDate(t.moveInDate)}{t.moveOutDate ? ` → Out: ${formatDate(t.moveOutDate)}` : ""}</div><div style={{ fontSize: 11, color: "#5b6663" }}>Tenure: {formatTenure(t)}</div></td>
      <td style={{ fontSize: 12 }}>{t.email || "—"}</td>
      <td className="rlm-mono" style={{ fontSize: 12 }}>{t.idType ? `${t.idType}: ` : ""}{t.idNumber || "—"}</td>
      <td><IdThumb path={t.idImagePath} /></td>
      <td>{t.address || "—"}</td>
      <td className="rlm-mono">{formatMoney(t.monthlyRent, settings.currency)}</td>
      <td style={{ fontSize: 12 }}>
        {(t.additionalFees || []).length === 0 ? "—" : t.additionalFees.map(f => `${f.label} ${formatMoney(f.amount, settings.currency)}`).join(", ")}
      </td>
      <td style={{ fontSize: 12 }}>{depositSummary(t, settings.currency)}
        {moveinKindsFor(t).map(k => {
          const r = moveinReceipt(t, k);
          return r
            ? <div key={k} style={{ color: "var(--green)", fontWeight: 600 }}>✓ {MOVEIN_KINDS[k].short} {formatDate(r.date)}</div>
            : <div key={k} style={{ color: "#5b6663" }}>○ {MOVEIN_KINDS[k].short} pending</div>;
        })}
      </td>
      <td style={{ fontSize: 12 }}>{isSemiMonthly(t) ? "15th & 30th" : `Due ${ordinal(t.dueDay)}`}{billingAheadMonths(t) > 0 && <div style={{ color: "#5b6663" }}>+{billingAheadMonths(t)} mo ahead</div>}</td>
      <td style={{ fontSize: 12, whiteSpace: "nowrap" }}>{leaseLabel(t)}{leaseEndDate(t) && <div style={{ color: "#5b6663" }}>~{formatDate(leaseEndDate(t))}</div>}</td>
      <td style={{ whiteSpace: "nowrap" }}>
        <button className="rlm-btn rlm-btn-ghost" style={{ padding: 6, marginRight: 6 }} onClick={() => setTenantForm(t)} aria-label={`Edit ${t.name}`}><Pencil size={14} /></button>
        {isArchivedTenant(t)
          ? <button className="rlm-btn rlm-btn-ghost" style={{ padding: "6px 10px", marginRight: 6 }} title="Restore to active" onClick={() => restoreActive(t)}><Undo2 size={14} /></button>
          : <button className="rlm-btn rlm-btn-ghost" style={{ padding: "6px 10px", marginRight: 6 }} title="Mark as moved out (keeps history)" onClick={() => markMovedOut(t)}><Home size={14} /></button>}
        {confirmDeleteId === t.id ? (
          <>
            <button className="rlm-btn rlm-btn-danger" style={{ padding: "6px 10px" }} onClick={() => deleteTenant(t.id)}>Confirm</button>
            <button className="rlm-btn rlm-btn-ghost" style={{ padding: "6px 10px", marginLeft: 6 }} onClick={() => setConfirmDeleteId(null)}>Cancel</button>
          </>
        ) : (
          <button className="rlm-btn rlm-btn-ghost" style={{ padding: 6 }} onClick={() => setConfirmDeleteId(t.id)} aria-label={`Delete ${t.name}`}><Trash2 size={14} /></button>
        )}
      </td>
    </tr>
  );
  const head = (<thead><tr><th>Room</th><th>Name / tenure</th><th>Login email</th><th>ID</th><th>ID photo</th><th>Address</th><th>Rent</th><th>Recurring</th><th>Advance / deposit</th><th>Schedule</th><th>Length of stay</th><th></th></tr></thead>);
  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 16, gap:12, flexWrap:"wrap" }}>
        <div>
          <h1 className="rlm-h1">Tenants</h1>
          <p className="rlm-sub" style={{ marginBottom: 0 }}>Room assignments, IDs, addresses, rent, and recurring charges. Previous renters stay below for income reference.</p>
        </div>
        {!tenantForm && <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}><button className="rlm-btn rlm-btn-primary" onClick={() => setTenantForm("new")}><Plus size={15} /> Add tenant</button><button className="rlm-btn rlm-btn-ghost" title="Add someone who already moved out, for past-income records" onClick={() => setTenantForm({ __previous: true })}><Home size={15} /> Add previous renter</button></div>}
      </div>

      {!tenantForm && (
        <div style={{ display:"flex", gap:10, flexWrap:"wrap", alignItems:"center", marginBottom:12 }}>
          <div className="rlm-search" style={{ position:"relative", flex:"1 1 220px" }}>
            <Search size={14} style={{ position:"absolute", left:10, top:"50%", transform:"translateY(-50%)", color:"#5b6663" }}/>
            <input className="rlm-input" style={{ paddingLeft:30 }} placeholder="Search by name, room, ID, address…" value={query} onChange={e=>setQuery(e.target.value)} aria-label="Search tenants" />
          </div>
          <div style={{ display:"flex", gap:8, flexWrap:"wrap", alignItems:"center" }}>
            <label style={{ fontSize:12, color:"#5b6663" }}>Moved in month
              <select className="rlm-select" style={{ marginLeft:6, minWidth:110 }} value={filterMonth} onChange={e=>setFilterMonth(e.target.value)} aria-label="Filter by move-in month">
                <option value="">All months</option>
                {MONTHS.map((mname,i)=>(<option key={mname} value={i+1}>{mname.slice(0,3)}</option>))}
              </select>
            </label>
            <label style={{ fontSize:12, color:"#5b6663" }}>Year
              <select className="rlm-select" style={{ marginLeft:6, minWidth:100 }} value={filterYear} onChange={e=>setFilterYear(e.target.value)} aria-label="Filter by move-in year">
                <option value="">All years</option>
                {moveInYears.map(yr=>(<option key={yr} value={yr}>{yr}</option>))}
              </select>
            </label>
            {(filterMonth !== "" || filterYear !== "") && <button className="rlm-btn rlm-btn-ghost" style={{ padding:"6px 10px" }} onClick={()=>{setFilterMonth(""); setFilterYear("");}}>Clear</button>}
          </div>
        </div>
      )}

      {tenantForm && (
        <TenantForm initial={tenantForm === "new" ? null : (tenantForm.__previous ? "__previous" : tenantForm)} tenants={tenants} onSave={saveTenant} onCancel={() => setTenantForm(null)} />
      )}

      {!tenantForm && (
        <>
        <div className="rlm-card">
          <h3 style={{ margin: "0 0 4px", fontFamily: "var(--font-display)", fontSize: 15 }}>Active renters ({actives.length})</h3>
          <p style={{ fontSize: 12, color: "#5b6663", margin: "0 0 10px" }}>Currently renting. Hover a row action: <Home size={11} style={{ verticalAlign: "-1px" }} /> marks moved-out (keeps history), pencil edits.</p>
          {actives.length === 0 ? (
            <p style={{ textAlign: "center", padding: "16px 0", color: "#5b6663" }}>{tenants.length===0 ? "No tenants added yet." : `No active renters match "${query}"`}</p>
          ) : (
            <table className="rlm-table">
              {head}
              <tbody>
                {actives.map(t => row(t))}
              </tbody>
            </table>
          )}
        </div>
        <div className="rlm-card" style={{ marginTop: 16, borderColor: "var(--brass)" }}>
          <h3 style={{ margin: "0 0 4px", fontFamily: "var(--font-display)", fontSize: 15 }}>Previous renters — history file ({previous.length})</h3>
          <p style={{ fontSize: 12, color: "#5b6663", margin: "0 0 10px" }}>Renters who ended their stay. Kept for income reference from past months/years even after new tenants replaced them. Their paid periods stay in all income reports. <Undo2 size={11} style={{ verticalAlign: "-1px" }} /> restores to active.</p>
          {previous.length === 0 ? (
            <p style={{ textAlign: "center", padding: "16px 0", color: "#5b6663" }}>No previous renters yet. To add one: <strong>Add tenant</strong> → fill move-in + choose <strong>Moved out</strong> status with move-out date → save → mark past periods Paid in Payments.</p>
          ) : (
            <table className="rlm-table">
              {head}
              <tbody>
                {previous.map(t => row(t))}
              </tbody>
            </table>
          )}
        </div>
        </>
      )}
    </div>
  );
}

function dayOfISO(iso) {
  const d = Number(String(iso || "").slice(8, 10));
  return d >= 1 && d <= 31 ? d : 1;
}

function TenantForm({ initial, tenants = [], onSave, onCancel }) {
  const [form, setForm] = useState(() => {
    if (initial && initial !== "__previous") {
      const d = dayOfISO(initial.moveInDate);
      // legacy records defaulted to dueDay 1 — re-anchor to move-in day unless admin set otherwise
      const due = Number(initial.dueDay) === 1 && d !== 1 ? d : (Number(initial.dueDay) || d);
      return { ...initial, dueDay: due };
    }
    const mi = todayISO();
    const preset = initial === "__previous" ? { status: "moved-out", moveOutDate: mi } : {};
    return { name: "", room: "", idType: "", idNumber: "", idImagePath: "", email: "", address: "", contact: "", monthlyRent: "", dueDay: dayOfISO(mi), moveInDate: mi, moveOutDate: "", status: "active", additionalFees: [], submeters: [], depositType: "none", advanceAmount: "", depositAmount: "", depositNotes: "", paymentFrequency: "monthly", leaseMonths: "", leaseYears: "", billingMonthsAhead: 0, endContract: false, ...preset };
  });
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));
  // tracks whether admin manually chose a due day (otherwise it follows the move-in day);
  // a legacy default of 1 counts as untouched, so old records re-anchor on next edit
  const [dueTouched, setDueTouched] = useState(() => {
    if (!initial || initial.dueDay == null || initial.dueDay === "") return false;
    const d = dayOfISO(initial.moveInDate);
    const n = Number(initial.dueDay);
    if (n === 1 && d !== 1) return false;
    return n !== d;
  });
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const previewUrl = useIdImageUrl(form.idImagePath || "");
  const rentNum = Number(form.monthlyRent);
  const valid = form.name.trim() && form.moveInDate && rentNum > 0;
  const dueDayNum = Number(form.dueDay);
  const dueDayValid = dueDayNum >=1 && dueDayNum <=31;
  const depositType = form.depositType || "none";
  const needsAdvance = depositType === "advance" || depositType === "both";
  const needsDeposit = depositType === "deposit" || depositType === "both";
  const paymentFrequency = form.paymentFrequency || "monthly";
  const semi = paymentFrequency === "semimonthly";
  const occupant = form.room ? tenants.find(t => t.room === form.room && t.id !== form.id) : null;
  const [endContract, setEndContract] = useState(false);

  function addFeeRow() {
    setForm(f => ({ ...f, additionalFees: [...(f.additionalFees || []), { id: uid(), label: "", amount: "" }] }));
  }
  function updateFeeRow(id, key, value) {
    setForm(f => ({ ...f, additionalFees: f.additionalFees.map(x => x.id === id ? { ...x, [key]: value } : x) }));
  }
  function removeFeeRow(id) {
    setForm(f => ({ ...f, additionalFees: f.additionalFees.filter(x => x.id !== id) }));
  }

  function addSubmeterRow() {
    setForm(f => ({ ...f, submeters: [...(f.submeters || []), { id: uid(), label: "", unit: "", rate: "" }] }));
  }
  function updateSubmeterRow(id, key, value) {
    setForm(f => ({ ...f, submeters: f.submeters.map(x => x.id === id ? { ...x, [key]: value } : x) }));
  }
  function removeSubmeterRow(id) {
    setForm(f => ({ ...f, submeters: f.submeters.filter(x => x.id !== id) }));
  }

  async function handleIdFile(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setUploadError("");
    try {
      const res = await uploadIdImage(file, { phone: form.contact, tenantId: form.id || initial?.id });
      set("idImagePath", res.path || res.dataUrl || "");
      if (res.localOnly) setUploadError("Supabase not connected — photo saved on this device only. Connect backend to sync it.");
    } catch (err) {
      setUploadError(err.message || "Upload failed");
    } finally {
      setUploading(false);
      try { e.target.value = ""; } catch {}
    }
  }

  async function removeIdImage() {
    const cur = form.idImagePath;
    set("idImagePath", "");
    if (cur && !String(cur).startsWith("data:")) {
      try { await deleteIdImage(cur); } catch {}
    }
  }

  return (
    <div className="rlm-card" style={{ marginBottom: 24 }}>
      <h3 style={{ fontFamily: "var(--font-display)", marginTop: 0 }}>{initial && initial !== "__previous" ? "Edit tenant" : initial === "__previous" ? "New previous renter (moved out)" : "New tenant"}</h3>
      {initial === "__previous" && <p style={{ fontSize: 12, color: "#5b6663", marginTop: -6 }}>For someone who already left BeDa. Fill move-in + move-out dates, then mark their past periods Paid in Payments so they count in income history.</p>}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
        <div className="rlm-field"><label className="rlm-label">Full name *</label><input className="rlm-input" required value={form.name} onChange={e => set("name", e.target.value)} placeholder="Juan Dela Cruz" aria-required="true" /></div>
        <div className="rlm-field">
          <label className="rlm-label">Room</label>
          <select className="rlm-select" value={form.room || ""} onChange={e => set("room", e.target.value)}>
            <option value="">— Select room —</option>
            {ROOMS.map(r => {
              const takenBy = tenants.find(t => t.room === r && t.id !== form.id);
              return <option key={r} value={r}>{r}{takenBy ? ` — occupied by ${takenBy.name}` : ""}</option>;
            })}
          </select>
          {occupant && (
            <p style={{ fontSize: 12, color: "var(--rust)", marginTop: 6, marginBottom: 0 }}>
              Heads up: {occupant.name} is already recorded in {form.room}. Saving will leave both tenants assigned to this room.
            </p>
          )}
        </div>
        <div className="rlm-field">
          <label className="rlm-label">ID type</label>
          <select className="rlm-select" value={form.idType || ""} onChange={e => set("idType", e.target.value)}>
            <option value="">— Select ID type —</option>
            {ID_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
          </select>
        </div>
        <div className="rlm-field"><label className="rlm-label">ID number</label><input className="rlm-input" value={form.idNumber || ""} onChange={e => set("idNumber", e.target.value)} placeholder="ID number" /></div>
        <div className="rlm-field" style={{ gridColumn: "1 / -1", background: "#F8F6F0", border: "1px dashed #C9C3B0", borderRadius: 6, padding: 12 }}>
          <label className="rlm-label"><Camera size={13} style={{ verticalAlign: "-2px", marginRight: 4 }} /> Valid ID photo — saved to backend (Supabase Storage)</label>
          {form.idImagePath ? (
            <div style={{ display: "flex", gap: 12, alignItems: "flex-start", flexWrap: "wrap", marginTop: 8 }}>
              {previewUrl ? (
                <a href={previewUrl} target="_blank" rel="noreferrer" title="Open full size">
                  <img src={previewUrl} alt="Renter ID" style={{ width: 140, height: 90, objectFit: "cover", borderRadius: 6, border: "1px solid var(--line)" }} />
                </a>
              ) : (
                <div style={{ width: 140, height: 90, display: "flex", alignItems: "center", justifyContent: "center", background: "#EFEDE3", borderRadius: 6, fontSize: 11, color: "#5b6663" }}>Loading preview…</div>
              )}
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <label className="rlm-btn rlm-btn-ghost" style={{ padding: "6px 10px", cursor: "pointer" }}>
                  <Upload size={13} /> Replace photo
                  <input type="file" accept="image/*" capture="environment" hidden onChange={handleIdFile} disabled={uploading} />
                </label>
                <button type="button" className="rlm-btn rlm-btn-ghost" style={{ padding: "6px 10px", color: "var(--rust)" }} onClick={removeIdImage}><Trash size={13} /> Remove</button>
              </div>
            </div>
          ) : (
            <div style={{ marginTop: 8 }}>
              <label className="rlm-btn rlm-btn-ghost" style={{ cursor: "pointer" }}>
                <Upload size={14} /> {uploading ? "Uploading…" : "Upload ID photo"}
                <input type="file" accept="image/*" capture="environment" hidden onChange={handleIdFile} disabled={uploading} />
              </label>
              <span style={{ fontSize: 11, color: "#5b6663", marginLeft: 8 }}>JPG/PNG/WebP, max 5MB. Stored in private bucket — never lost on browser clear.</span>
            </div>
          )}
          {uploading && <div style={{ fontSize: 12, color: "#5b6663", marginTop: 6 }}>Uploading to backend…</div>}
          {uploadError && <div style={{ fontSize: 12, color: "var(--rust)", marginTop: 6 }}>{uploadError}</div>}
        </div>
        <div className="rlm-field" style={{ gridColumn: "1 / -1" }}><label className="rlm-label">Address</label><input className="rlm-input" value={form.address} onChange={e => set("address", e.target.value)} placeholder="Barangay, City" /></div>
        <div className="rlm-field"><label className="rlm-label">Contact number (renter login phone)</label><input className="rlm-input" type="tel" value={form.contact} onChange={e => set("contact", e.target.value)} placeholder="09xx xxx xxxx" /></div>
        <div className="rlm-field"><label className="rlm-label">Renter login email (saved by admin)</label><input className="rlm-input" type="email" value={form.email || ""} onChange={e => set("email", e.target.value)} placeholder="renter@example.com" /></div>
        <div className="rlm-field"><label className="rlm-label">Monthly rent (total) *</label><input className="rlm-input" type="number" min="0" step="0.01" value={form.monthlyRent} onChange={e => set("monthlyRent", e.target.value)} placeholder="e.g. 4500" required />
          {form.monthlyRent !== "" && rentNum <=0 && <span style={{ fontSize:11, color:"var(--rust)" }}>Rent must be greater than 0</span>}
        </div>
        <div className="rlm-field"><label className="rlm-label">Move-in date * (rent starts here)</label><input className="rlm-input" type="date" value={form.moveInDate} onChange={e => { const v = e.target.value; setForm(f => ({ ...f, moveInDate: v, dueDay: dueTouched ? f.dueDay : dayOfISO(v) })); }} required /></div>
        <div className="rlm-field">
          <label className="rlm-label">Renter status</label>
          <select className="rlm-select" value={form.status === "moved-out" || form.status === "archived" ? "moved-out" : "active"} onChange={e => set("status", e.target.value)}>
            <option value="active">Active (currently renting)</option>
            <option value="moved-out">Moved out (previous renter — kept for history / income records)</option>
          </select>
        </div>
        {(form.status === "moved-out" || form.status === "archived") && (
          <div className="rlm-field"><label className="rlm-label">Move-out date * (day they left BeDa)</label><input className="rlm-input" type="date" value={form.moveOutDate || ""} onChange={e => set("moveOutDate", e.target.value)} />
            <span style={{ fontSize: 11, color: "#5b6663" }}>Billing stops at this month. Past paid periods stay in income reports.</span>
          </div>
        )}
        <div className="rlm-field" style={{ marginTop: 8 }}>
          <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 13, cursor: "pointer" }}>
            <input type="checkbox" checked={endContract} onChange={e => setEndContract(e.target.checked)} />
            End contract (sets status to moved-out with today's date)
          </label>
        </div>
        <div className="rlm-field"><label className="rlm-label">Payment schedule</label>
          <select className="rlm-select" value={paymentFrequency} onChange={e => set("paymentFrequency", e.target.value)}>
            <option value="monthly">Once a month</option>
            <option value="semimonthly">Twice a month (15th & 30th, no late interest)</option>
          </select>
        </div>
        {!semi && (
          <div className="rlm-field"><label className="rlm-label">Due day of month *</label><input className="rlm-input" type="number" min="1" max="31" value={form.dueDay} onChange={e => { setDueTouched(true); set("dueDay", e.target.value); }} />
            {!dueDayValid && <span style={{ fontSize:11, color:"var(--rust)" }}>Must be 1–31</span>}
            {dueDayValid && !dueTouched && <span style={{ fontSize:11, color:"#5b6663" }}>Auto-set from move-in day ({form.moveInDate ? `due every ${ordinal(dayOfISO(form.moveInDate))}` : ""}) — change only if rent is due on a different day.</span>}
          </div>
        )}
        <div className="rlm-field"><label className="rlm-label">Length of stay — months</label><input className="rlm-input" type="number" min="0" max="11" step="1" placeholder="e.g. 6" value={form.leaseMonths ?? ""} onChange={e => set("leaseMonths", e.target.value)} />
          <span style={{ fontSize:11, color:"#5b6663" }}>Intake Q9 — leave blank if open-ended.</span>
        </div>
        <div className="rlm-field"><label className="rlm-label">Length of stay — years</label><input className="rlm-input" type="number" min="0" max="10" step="1" placeholder="e.g. 1" value={form.leaseYears ?? ""} onChange={e => set("leaseYears", e.target.value)} />
          {leaseTotalMonths(form) && <span style={{ fontSize:11, color:"#5b6663" }}>Lease: {leaseLabel(form)}{leaseEndDate(form) ? ` • ends ~${formatDate(leaseEndDate(form))}` : ""}</span>}
        </div>
        <div className="rlm-field"><label className="rlm-label">Extra months to bill ahead</label><input className="rlm-input" type="number" min="0" max="24" step="1" placeholder="0" value={form.billingMonthsAhead ?? 0} onChange={e => set("billingMonthsAhead", e.target.value)} />
          <span style={{ fontSize:11, color:"#5b6663" }}>0 = current month only. 1 = add next month, 12 = add a full year — future months appear in Payments for advance payment.</span>
        </div>
      </div>
      {semi && (
        <p style={{ fontSize: 12, color: "#5b6663", marginTop: -6, marginBottom: 14 }}>
          The monthly rent above (plus any recurring charges) will be split into two equal installments, due on the 15th and the 30th of each month. No 1%-per-day late interest is applied to this tenant.
        </p>
      )}

      <div className="rlm-field" style={{ marginTop: 8 }}>
        <label className="rlm-label">Recurring monthly charges (optional)</label>
        <p style={{ fontSize: 12, color: "#5b6663", marginTop: -4, marginBottom: 10 }}>Fixed fees that apply every month, e.g. Wifi. For variable bills like electricity/water, add per-period in Payments.</p>
        {(form.additionalFees || []).map(fee => (
          <div key={fee.id} style={{ display: "flex", gap: 8, marginBottom: 8, alignItems: "center" }}>
            <input className="rlm-input" placeholder="e.g. Wifi" value={fee.label} onChange={e => updateFeeRow(fee.id, "label", e.target.value)} />
            <input className="rlm-input" style={{ maxWidth: 130 }} type="number" min="0" step="0.01" placeholder="Amount" value={fee.amount} onChange={e => updateFeeRow(fee.id, "amount", e.target.value)} />
            <button type="button" className="rlm-btn rlm-btn-ghost" style={{ padding: 8 }} onClick={() => removeFeeRow(fee.id)} aria-label="Remove charge"><X size={14} /></button>
          </div>
        ))}
        <button type="button" className="rlm-btn rlm-btn-ghost" onClick={addFeeRow}><Plus size={14} /> Add recurring charge</button>
      </div>

      <div className="rlm-field" style={{ marginTop: 8 }}>
        <label className="rlm-label">Submeters / usage-based utilities (optional)</label>
        <p style={{ fontSize: 12, color: "#5b6663", marginTop: -4, marginBottom: 10 }}>
          For electricity, water, or anything billed by submeter. Set rate per unit here, then each period in Payments you enter previous/current — consumption & amount auto-calculated.
        </p>
        {(form.submeters || []).map(sm => (
          <div key={sm.id} style={{ display: "flex", gap: 8, marginBottom: 8, alignItems: "center", flexWrap: "wrap" }}>
            <input className="rlm-input" style={{ flex: "1 1 160px" }} placeholder="e.g. Electricity" value={sm.label} onChange={e => updateSubmeterRow(sm.id, "label", e.target.value)} />
            <input className="rlm-input" style={{ maxWidth: 110 }} placeholder="Unit, e.g. kWh" value={sm.unit} onChange={e => updateSubmeterRow(sm.id, "unit", e.target.value)} />
            <input className="rlm-input" style={{ maxWidth: 130 }} type="number" min="0" step="0.01" placeholder="Rate/unit" value={sm.rate} onChange={e => updateSubmeterRow(sm.id, "rate", e.target.value)} />
            <button type="button" className="rlm-btn rlm-btn-ghost" style={{ padding: 8 }} onClick={() => removeSubmeterRow(sm.id)} aria-label="Remove submeter"><X size={14} /></button>
          </div>
        ))}
        <button type="button" className="rlm-btn rlm-btn-ghost" onClick={addSubmeterRow}><Plus size={14} /> Add submeter</button>
      </div>

      <div className="rlm-field" style={{ marginTop: 8 }}>
        <label className="rlm-label">Advance / deposit on move-in</label>
        <p style={{ fontSize: 12, color: "#5b6663", marginTop: -4, marginBottom: 10 }}>What the tenant paid upfront — separate from monthly rent, not in payment schedule.</p>
        <select className="rlm-select" style={{ maxWidth: 320, marginBottom: 10 }} value={depositType} onChange={e => set("depositType", e.target.value)}>
          {Object.entries(DEPOSIT_TYPES).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
        </select>
        {(needsAdvance || needsDeposit) && (
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
            {needsAdvance && (
              <div className="rlm-field" style={{ marginBottom: 0, width: 180 }}>
                <label className="rlm-label">Advance amount</label>
                <input className="rlm-input" type="number" min="0" placeholder={form.monthlyRent || "0"} value={form.advanceAmount} onChange={e => set("advanceAmount", e.target.value)} />
              </div>
            )}
            {needsDeposit && (
              <div className="rlm-field" style={{ marginBottom: 0, width: 180 }}>
                <label className="rlm-label">Deposit amount</label>
                <input className="rlm-input" type="number" min="0" placeholder={form.monthlyRent || "0"} value={form.depositAmount} onChange={e => set("depositAmount", e.target.value)} />
              </div>
            )}
          </div>
        )}
        {depositType === "custom" && (
          <div className="rlm-field" style={{ marginBottom: 0, marginTop: 4 }}>
            <label className="rlm-label">Describe the arrangement</label>
            <input className="rlm-input" placeholder="e.g. Half month advance, no deposit" value={form.depositNotes} onChange={e => set("depositNotes", e.target.value)} />
          </div>
        )}
      </div>

      <div style={{ display: "flex", gap: 10, marginTop: 18 }}>
        <button className="rlm-btn rlm-btn-primary" disabled={!valid || (!semi && !dueDayValid) || ((form.status === "moved-out" || form.status === "archived") && !(form.moveOutDate && form.moveOutDate >= form.moveInDate))} style={{ opacity: valid && (semi || dueDayValid) ? 1 : 0.5 }} onClick={() => { if (valid && (semi || dueDayValid)) onSave({
          ...form,
          id: form.id || uid(),
          monthlyRent: Number(form.monthlyRent),
          dueDay: semi ? 1 : Number(form.dueDay),
          paymentFrequency,
          status: endContract || (form.status === "moved-out" || form.status === "archived") ? "moved-out" : "active",
          moveOutDate: endContract ? todayISO() : (form.status === "moved-out" || form.status === "archived") ? (form.moveOutDate || "") : "",
          additionalFees: (form.additionalFees || []).filter(f => f.label.trim() && f.amount !== "").map(f => ({ id: f.id, label: f.label.trim(), amount: Number(f.amount) || 0 })),
          submeters: (form.submeters || []).filter(s => s.label.trim() && s.rate !== "").map(s => ({ id: s.id, label: s.label.trim(), unit: (s.unit || "").trim(), rate: Number(s.rate) || 0 })),
          depositType,
          advanceAmount: needsAdvance ? (Number(form.advanceAmount) || Number(form.monthlyRent) || 0) : 0,
          depositAmount: needsDeposit ? (Number(form.depositAmount) || Number(form.monthlyRent) || 0) : 0,
          depositNotes: depositType === "custom" ? (form.depositNotes || "") : "",
          leaseMonths: Math.min(Math.max(Math.floor(Number(form.leaseMonths) || 0), 0), 11),
          leaseYears: Math.min(Math.max(Math.floor(Number(form.leaseYears) || 0), 0), 10),
          billingMonthsAhead: billingAheadMonths(form),
        }).catch(()=>{}) }}>Save tenant</button>
        <button className="rlm-btn rlm-btn-ghost" onClick={onCancel}><X size={14} /> Cancel</button>
      </div>
      {!valid && <p style={{ fontSize:12, color:"var(--rust)", marginTop:8 }}>Fill required fields (name, rent &gt;0, move-in date).</p>}
      {(form.status === "moved-out" || form.status === "archived") && !(form.moveOutDate && form.moveOutDate >= form.moveInDate) && <p style={{ fontSize:12, color:"var(--rust)", marginTop:8 }}>Previous renters need a move-out date on/after the move-in date.</p>}
      {(form.status === "moved-out" || form.status === "archived") && <p style={{ fontSize:12, color:"#5b6663", marginTop:8 }}>Tip: to record a previous renter's past income, save them as <strong>Moved out</strong> with move-in + move-out dates, then go to <strong>Payments</strong> and mark their past periods as Paid (choose Cash/GCash…). They stay in history even after new tenants replace them.</p>}
      {(endContract) && <p style={{ fontSize:12, color:"#5b6663", marginTop:8 }}>When saved, this tenant's contract will be ended and status set to <strong>moved-out</strong> with today's date as the move-out date.</p>}
    </div>
  );
}

function TenantPicker({ tenants, selectedTenantId, setSelectedTenantId }) {
  return (
    <div className="rlm-field no-print" style={{ maxWidth: 320 }}>
      <label className="rlm-label">Tenant</label>
      <select className="rlm-select" value={selectedTenantId || ""} onChange={e => setSelectedTenantId(e.target.value)}>
        <option value="" disabled>Select a tenant</option>
        {tenants.map(t => <option key={t.id} value={t.id}>{t.name}{t.room ? ` — ${t.room}` : ""}{isArchivedTenant(t) ? " (moved out)" : ""}</option>)}
      </select>
    </div>
  );
}

// Admin panel: record 1-month advance / deposit receipt the moment money is received
// (works before the first rent due date). Saved on the tenant record, so it syncs
// via the same cloud blob and is printable from the Invoice / Official Receipt tabs.
function AdvanceDepositPanel({ tenant, settings, onSaveTenant, showToast }) {
  const kinds = moveinKindsFor(tenant);
  const [editing, setEditing] = useState(null); // 'advance' | 'deposit' | null
  const [form, setForm] = useState({ amount: "", date: todayISO(), method: "Cash", orNo: "" });
  if (kinds.length === 0) return null;
  const startEdit = (kind) => {
    const existing = moveinReceipt(tenant, kind);
    setForm({
      amount: existing ? String(existing.amount) : String(moveinConfiguredAmount(tenant, kind) || ""),
      date: existing?.date || todayISO(),
      method: existing?.method || "Cash",
      orNo: existing?.orNo || "",
    });
    setEditing(kind);
  };
  const saveReceipt = async (kind) => {
    const amount = Number(form.amount) || 0;
    if (amount <= 0) { showToast("Enter an amount greater than 0"); return; }
    if (!form.date) { showToast("Enter the date received"); return; }
    const receipt = { amount, date: form.date, method: form.method || "Cash", orNo: String(form.orNo || "").trim() };
    await onSaveTenant({ ...tenant, [kind === "advance" ? "advanceReceipt" : "depositReceipt"]: receipt }, { silent: true });
    setEditing(null);
    showToast(`${MOVEIN_KINDS[kind].label} recorded ✓ — printable in Invoice / Official Receipt`);
  };
  const clearReceipt = async (kind) => {
    const key = kind === "advance" ? "advanceReceipt" : "depositReceipt";
    const updated = { ...tenant };
    delete updated[key];
    await onSaveTenant(updated, { silent: true });
    setEditing(null);
    showToast(`${MOVEIN_KINDS[kind].label} receipt cleared`);
  };
  return (
    <div className="rlm-card no-print" style={{ marginBottom: 16, borderColor: "var(--brass)" }}>
      <h3 style={{ marginTop: 0, fontFamily: "var(--font-display)" }}>Advance / Deposit — record receipt</h3>
      <p style={{ fontSize: 12, color: "#5b6663", marginTop: -6 }}>Issue any time — even before the first due date. Once recorded, print the invoice or Official Receipt from the Invoice / Official Receipt tabs.</p>
      {kinds.map(kind => {
        const rec = moveinReceipt(tenant, kind);
        const isEditing = editing === kind;
        return (
          <div key={kind} style={{ borderTop: "1px solid var(--line)", paddingTop: 10, marginTop: 10 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
              <strong style={{ fontSize: 14 }}>{MOVEIN_KINDS[kind].label} <span style={{ fontWeight: 400, color: "#5b6663" }}>({formatMoney(moveinConfiguredAmount(tenant, kind), settings.currency)})</span></strong>
              {rec
                ? <span style={{ fontSize: 12, fontWeight: 700, color: "var(--green)" }}><CheckCircle2 size={13} style={{ verticalAlign: "-2px" }} /> RECEIVED</span>
                : <span style={{ fontSize: 12, fontWeight: 700, color: "var(--brass)" }}><Clock size={13} style={{ verticalAlign: "-2px" }} /> PENDING</span>}
            </div>
            {rec && !isEditing && <div style={{ fontSize: 13, marginTop: 4 }}>{moveinReceiptSummary(tenant, kind, settings.currency)}</div>}
            {isEditing ? (
              <div className="rlm-form-grid">
                <div className="rlm-field"><label className="rlm-label">Amount received *</label><input className="rlm-input" type="number" min="0" step="0.01" value={form.amount} onChange={e => setForm(f => ({ ...f, amount: e.target.value }))} /></div>
                <div className="rlm-field"><label className="rlm-label">Date received *</label><input className="rlm-input" type="date" value={form.date} onChange={e => setForm(f => ({ ...f, date: e.target.value }))} /></div>
                <div className="rlm-field"><label className="rlm-label">Method</label>
                  <select className="rlm-select" value={form.method} onChange={e => setForm(f => ({ ...f, method: e.target.value }))}>
                    {PAYMENT_METHODS.map(m => <option key={m} value={m}>{m}</option>)}
                  </select>
                </div>
                <div className="rlm-field"><label className="rlm-label">OR No. (optional)</label><input className="rlm-input" value={form.orNo} onChange={e => setForm(f => ({ ...f, orNo: e.target.value }))} placeholder="OR-2026-0001" /></div>
                <div className="rlm-form-grid-actions">
                  <button type="button" className="rlm-btn rlm-btn-primary" style={{ padding: "8px 12px" }} onClick={() => saveReceipt(kind)}>Save receipt</button>
                  <button type="button" className="rlm-btn rlm-btn-ghost" style={{ padding: "8px 12px" }} onClick={() => setEditing(null)}>Cancel</button>
                </div>
              </div>
            ) : (
              <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
                <button type="button" className="rlm-btn rlm-btn-ghost" style={{ padding: "6px 10px" }} onClick={() => startEdit(kind)}><Pencil size={13} /> {rec ? "Edit receipt" : "Record receipt"}</button>
                {rec && <button type="button" className="rlm-btn rlm-btn-ghost" style={{ padding: "6px 10px", color: "var(--rust)" }} onClick={() => clearReceipt(kind)}><Trash2 size={13} /> Clear</button>}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function PaymentsTab({ tenants, payments, settings, selectedTenant, selectedTenantId, setSelectedTenantId, payingKey, setPayingKey, paymentForm, setPaymentForm, chargesOpenKey, setChargesOpenKey, chargeInput, setChargeInput, addCharge, removeCharge, saveMeterReading, removeMeterReading, notesOpenKey, setNotesOpenKey, noteInput, setNoteInput, saveNote, markPaid, undoPaid, goInvoice, goReceipt, onSaveTenant, showToast }) {
  const periods = selectedTenant ? getPeriodsForTenant(selectedTenant) : [];
  const submeters = selectedTenant?.submeters || [];
  const [meterInputs, setMeterInputs] = useState({});
  const [filter, setFilter] = useState("all");

  useEffect(() => {
    if (!chargesOpenKey || !selectedTenant) { setMeterInputs({}); return; }
    const tenantPayments = payments[selectedTenant.id] || {};
    const existing = tenantPayments[chargesOpenKey] || {};
    const savedReadings = existing.meterReadings || {};
    const inputs = {};
    submeters.forEach(sm => {
      const saved = savedReadings[sm.id];
      const defaultPrevious = getPreviousMeterReading(selectedTenant, payments, sm.id, chargesOpenKey);
      inputs[sm.id] = {
        previous: saved && saved.previous !== undefined ? String(saved.previous) : String(defaultPrevious),
        current: saved && saved.current !== undefined ? String(saved.current) : "",
      };
    });
    setMeterInputs(inputs);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chargesOpenKey, selectedTenant?.id]);

  const filteredPeriods = periods.filter(p=>{
    if(filter==="all") return true;
    const info=getPeriodInfo(selectedTenant, payments, p.year, p.month, p.half);
    if (filter === "ahead") {
      const now = new Date();
      now.setHours(23,59,59,999);
      return info.status !== "paid" && info.dueDate > now;
    }
    return info.status===filter;
  });
  const aheadMonths = selectedTenant ? billingAheadMonths(selectedTenant) : 0;
  const bumpAhead = async (delta) => {
    if (!selectedTenant || !onSaveTenant) return;
    const next = Math.min(Math.max(0, aheadMonths + delta), 24);
    await onSaveTenant({ ...selectedTenant, billingMonthsAhead: next }, { silent: true });
    try { showToast(next > 0 ? `Billing ahead: +${next} month${next===1?"":"s"} — future months now in Payments` : "Billing ahead cleared — future months hidden"); } catch {}
  };

  return (
    <div>
      <h1 className="rlm-h1">Payments</h1>
      <p className="rlm-sub">Track dues and mark rent as paid. Recurring charges apply automatically; enter submeter readings or add one-off charges per period. 1% per day late fee auto-applies when unpaid past due date (once-a-month schedule).</p>

      {tenants.length === 0 ? (
        <div className="rlm-card"><p style={{ margin: 0 }}>Add a tenant first to start tracking payments.</p></div>
      ) : (
        <>
          <TenantPicker tenants={tenants} selectedTenantId={selectedTenantId} setSelectedTenantId={setSelectedTenantId} />
          {selectedTenant && (
            <>
              <AdvanceDepositPanel tenant={selectedTenant} settings={settings} onSaveTenant={onSaveTenant} showToast={showToast} />
              <div style={{ display:"flex", gap:8, margin:"8px 0 12px", flexWrap:"wrap", alignItems:"center" }} className="no-print">
                {[
                  {id:"all", label:"All"},
                  {id:"due", label:"Due"},
                  {id:"overdue", label:"Overdue"},
                  {id:"ahead", label:"Ahead (future)"},
                  {id:"paid", label:"Paid"},
                ].map(f=> (
                  <button key={f.id} className={filter===f.id ? "rlm-btn rlm-btn-primary" : "rlm-btn rlm-btn-ghost"} style={{ padding:"6px 12px", fontSize:12 }} onClick={()=>setFilter(f.id)}>{f.label}</button>
                ))}
                <span style={{ fontSize:12, color:"#5b6663", alignSelf:"center", marginLeft:4 }}>{filteredPeriods.length} period(s)</span>
                {!isArchivedTenant(selectedTenant) && (
                  <>
                    <span style={{ flex:1 }} />
                    <span style={{ fontSize:12, color:"#5b6663" }}>Add months/year:</span>
                    <button className="rlm-btn rlm-btn-ghost" style={{ padding:"6px 10px", fontSize:12 }} onClick={()=>bumpAhead(1)}>+1 month</button>
                    <button className="rlm-btn rlm-btn-ghost" style={{ padding:"6px 10px", fontSize:12 }} onClick={()=>bumpAhead(12)}>+12 months (1 yr)</button>
                    {aheadMonths > 0 && <button className="rlm-btn rlm-btn-ghost" style={{ padding:"6px 10px", fontSize:12 }} onClick={()=>bumpAhead(-aheadMonths)}>Clear ahead ({aheadMonths})</button>}
                  </>
                )}
              </div>
              {aheadMonths > 0 && <p style={{ fontSize:12, color:"#5b6663", margin:"-4px 0 10px" }} className="no-print">Billing ahead by {aheadMonths} month{aheadMonths===1?"":"s"} — future months are shown above for advance payment. No late interest applies until their due date.</p>}
              <div className="rlm-card" style={{ marginTop: 4 }}>
                <table className="rlm-table">
                  <thead><tr><th>Period</th><th>Due date</th><th>Rent + charges</th><th>Interest</th><th>Total</th><th>Status</th><th></th></tr></thead>
                  <tbody>
                    {filteredPeriods.map(period => {
                      const info = getPeriodInfo(selectedTenant, payments, period.year, period.month, period.half);
                      const isPaying = payingKey === period.key;
                      const isEditingCharges = chargesOpenKey === period.key;
                      const isEditingNotes = notesOpenKey === period.key;
                      const extrasLines = [
                        ...info.recurringFees.map(f => `${f.label} ${formatMoney(f.amount, settings.currency)}`),
                        ...info.charges.map(c => `${c.label} ${formatMoney(c.amount, settings.currency)}`),
                      ];
                      return (
                        <Fragment key={period.key}>
                          <tr>
                            <td>
                              {periodDisplayLabel(period.year, period.month, period.half)}
                              <div>
                                <button className="rlm-btn rlm-btn-ghost" style={{ padding: "3px 8px", marginTop: 4, fontSize: 12 }}
                                  onClick={() => { setNotesOpenKey(isEditingNotes ? null : period.key); setNoteInput(info.notes || ""); }}>
                                  <FileText size={12} /> Notes
                                </button>
                              </div>
                              {info.notes && !isEditingNotes && (
                                <div style={{ fontSize: 11, color: "#5b6663", marginTop: 4, maxWidth: 170, whiteSpace: "pre-wrap", fontStyle: "italic" }}>{info.notes}</div>
                              )}
                            </td>
                            <td className="rlm-mono">{formatDate(toISODate(info.dueDate))}</td>
                            <td>
                              <div className="rlm-mono">{formatMoney(info.subtotal, settings.currency)}</div>
                              {extrasLines.length > 0 && <div className="rlm-extras-line">{extrasLines.join(" · ")}</div>}
                              {info.status !== "paid" && (
                                <button className="rlm-btn rlm-btn-ghost" style={{ padding: "3px 8px", marginTop: 4, fontSize: 12 }} onClick={() => setChargesOpenKey(isEditingCharges ? null : period.key)}>
                                  <Pencil size={12} /> Charges
                                </button>
                              )}
                            </td>
                            <td className="rlm-mono" style={{ color: info.interest > 0 ? "var(--rust)" : "inherit" }}>{info.interest > 0 ? formatMoney(info.interest, settings.currency) : "—"}</td>
                            <td className="rlm-mono" style={{ fontWeight: 600 }}>{formatMoney(info.total, settings.currency)}</td>
                            <td>
                              <span style={{ fontSize: 12, fontWeight: 600, textTransform: "uppercase", color: info.status === "paid" ? "var(--green)" : info.status === "overdue" ? "var(--rust)" : "var(--brass)" }}>{info.status}</span>
                              {info.status !== "paid" && (()=>{ const now=new Date(); now.setHours(23,59,59,999); return info.dueDate > now ? <div style={{ fontSize:11, color:"#5b6663" }}>Ahead</div> : null; })()}
                              {info.status === "paid" && <div style={{ fontSize: 11, color: "#5b6663" }}>on {formatDate(info.paidDate)}{info.paymentMethod ? ` • via ${info.paymentMethod}` : ""}</div>}
                            </td>
                            <td style={{ whiteSpace: "nowrap" }}>
                              {info.status === "paid" ? (
                                <div style={{ display: "flex", gap: 6, flexWrap:"wrap" }}>
                                  <button className="rlm-btn rlm-btn-ghost" style={{ padding: "6px 10px" }} onClick={() => goInvoice(period.key)}>Invoice</button>
                                  <button className="rlm-btn rlm-btn-brass" style={{ padding: "6px 10px" }} onClick={() => goReceipt(period.key)}>O.R.</button>
                                  <button className="rlm-btn rlm-btn-ghost" style={{ padding: 6 }} title="Undo payment" onClick={() => undoPaid(selectedTenant, period.key)}><Undo2 size={14} /></button>
                                </div>
                              ) : (
                                <button className="rlm-btn rlm-btn-brass" onClick={() => { setPayingKey(period.key); setPaymentForm({ amount: String(info.total.toFixed(2)), date: todayISO(), method: normalizeMethod((payments[selectedTenant.id] || {})[period.key]?.paymentMethod || "Cash") }); }}>Mark paid</button>
                              )}
                            </td>
                          </tr>
                          {isEditingNotes && (
                            <tr>
                              <td colSpan={7} style={{ background: "#F4F1E7" }}>
                                <div style={{ fontSize: 12, color: "#5b6663", marginBottom: 8 }}>
                                  Notes for {periodDisplayLabel(period.year, period.month, period.half)}:
                                </div>
                                <textarea className="rlm-input" style={{ width: "100%", minHeight: 70, fontFamily: "inherit", resize: "vertical" }}
                                  value={noteInput} onChange={e => setNoteInput(e.target.value)}
                                  placeholder="e.g. Partial payment, arrangement, etc." />
                                <div style={{ display: "flex", gap: 10, marginTop: 8 }}>
                                  <button className="rlm-btn rlm-btn-primary" onClick={() => saveNote(selectedTenant, period, noteInput)}>Save note</button>
                                  <button className="rlm-btn rlm-btn-ghost" onClick={() => setNotesOpenKey(null)}>Cancel</button>
                                </div>
                              </td>
                            </tr>
                          )}
                          {isEditingCharges && (
                            <tr>
                              <td colSpan={7} style={{ background: "#F4F1E7" }}>
                                {submeters.length > 0 && (
                                  <div style={{ marginBottom: 16 }}>
                                    <div style={{ fontSize: 12, color: "#5b6663", marginBottom: 8 }}>
                                      Submeter readings as of {formatDate(toISODate(info.dueDate))}:
                                    </div>
                                    {submeters.map(sm => {
                                      const mi = meterInputs[sm.id] || { previous: "0", current: "" };
                                      const hasCurrent = mi.current !== "" && mi.current !== undefined;
                                      const { consumption, amount } = computeMeterAmount(mi.previous, mi.current, sm.rate);
                                      const savedForThisMeter = ((payments[selectedTenant.id] || {})[period.key] || {}).meterReadings?.[sm.id];
                                      return (
                                        <div key={sm.id} style={{ display: "flex", gap: 10, alignItems: "flex-end", flexWrap: "wrap", marginBottom: 10, paddingBottom: 10, borderBottom: "1px dashed var(--line)" }}>
                                          <div style={{ minWidth: 100, fontSize: 13, fontWeight: 600, paddingBottom: 9 }}>{sm.label}</div>
                                          <div className="rlm-field" style={{ marginBottom: 0, width: 120 }}>
                                            <label className="rlm-label">Previous</label>
                                            <input className="rlm-input" type="number" min="0" step="0.01" value={mi.previous}
                                              onChange={e => setMeterInputs(inp => ({ ...inp, [sm.id]: { ...inp[sm.id], previous: e.target.value } }))} />
                                          </div>
                                          <div className="rlm-field" style={{ marginBottom: 0, width: 120 }}>
                                            <label className="rlm-label">Current</label>
                                            <input className="rlm-input" type="number" min="0" step="0.01" value={mi.current}
                                              onChange={e => setMeterInputs(inp => ({ ...inp, [sm.id]: { ...inp[sm.id], current: e.target.value } }))} />
                                          </div>
                                          <div style={{ fontSize: 12, color: "#5b6663", paddingBottom: 9, minWidth: 150 }}>
                                            {hasCurrent ? `${consumption}${sm.unit ? " " + sm.unit : ""} × ${formatMoney(sm.rate, settings.currency)} = ` : "Rate "}
                                            <span className="rlm-mono" style={{ fontWeight: 600, color: "var(--ink)" }}>{hasCurrent ? formatMoney(amount, settings.currency) : formatMoney(sm.rate, settings.currency) + `/${sm.unit || "unit"}`}</span>
                                          </div>
                                          <button className="rlm-btn rlm-btn-primary" style={{ padding: "6px 10px" }} disabled={!hasCurrent}
                                            onClick={() => saveMeterReading(selectedTenant, period, sm, mi.previous, mi.current)}>Save reading</button>
                                          {savedForThisMeter && (
                                            <button className="rlm-btn rlm-btn-ghost" style={{ padding: "6px 10px" }} onClick={() => removeMeterReading(selectedTenant, period, sm.id)}>Clear</button>
                                          )}
                                        </div>
                                      );
                                    })}
                                  </div>
                                )}
                                <div style={{ fontSize: 12, color: "#5b6663", marginBottom: 8 }}>Other one-off charges for {periodDisplayLabel(period.year, period.month, period.half)}:</div>
                                {info.charges.filter(c => !String(c.id).startsWith("meter:")).length > 0 && (
                                  <div style={{ marginBottom: 10 }}>
                                    {info.charges.filter(c => !String(c.id).startsWith("meter:")).map(c => (
                                      <div key={c.id} style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 6, fontSize: 14 }}>
                                        <span style={{ minWidth: 140 }}>{c.label}</span>
                                        <span className="rlm-mono">{formatMoney(c.amount, settings.currency)}</span>
                                        <button className="rlm-btn rlm-btn-ghost" style={{ padding: 5 }} onClick={() => removeCharge(selectedTenant, period, c.id)}><Trash2 size={13} /></button>
                                      </div>
                                    ))}
                                  </div>
                                )}
                                <div style={{ display: "flex", gap: 10, alignItems: "flex-end", flexWrap: "wrap" }}>
                                  <div className="rlm-field" style={{ marginBottom: 0, width: 180 }}><label className="rlm-label">Charge label</label><input className="rlm-input" placeholder="e.g. Repair fee" value={chargeInput.label} onChange={e => setChargeInput(f => ({ ...f, label: e.target.value }))} /></div>
                                  <div className="rlm-field" style={{ marginBottom: 0, width: 130 }}><label className="rlm-label">Amount</label><input className="rlm-input" type="number" min="0" step="0.01" value={chargeInput.amount} onChange={e => setChargeInput(f => ({ ...f, amount: e.target.value }))} /></div>
                                  <button className="rlm-btn rlm-btn-primary" onClick={() => addCharge(selectedTenant, period, chargeInput.label, chargeInput.amount)}><Plus size={14} /> Add charge</button>
                                  <button className="rlm-btn rlm-btn-ghost" onClick={() => setChargesOpenKey(null)}>Done</button>
                                </div>
                              </td>
                            </tr>
                          )}
                          {isPaying && (
                            <tr>
                              <td colSpan={7} style={{ background: "#F4F1E7" }}>
                                <div style={{ display: "flex", gap: 14, alignItems: "flex-end", flexWrap: "wrap" }}>
                                  <div className="rlm-field" style={{ marginBottom: 0, width: 160 }}><label className="rlm-label">Amount paid</label><input className="rlm-input" type="number" min="0" step="0.01" value={paymentForm.amount} onChange={e => setPaymentForm(f => ({ ...f, amount: e.target.value }))} /></div>
                                  <div className="rlm-field" style={{ marginBottom: 0, width: 170 }}><label className="rlm-label">Date paid</label><input className="rlm-input" type="date" value={paymentForm.date} onChange={e => setPaymentForm(f => ({ ...f, date: e.target.value }))} /></div>
                                  <div className="rlm-field" style={{ marginBottom: 0, width: 170 }}><label className="rlm-label">Paid through</label>
                                    <select className="rlm-select" value={paymentForm.method || "Cash"} onChange={e => setPaymentForm(f => ({ ...f, method: e.target.value }))}>
                                      {PAYMENT_METHODS.map(m => <option key={m} value={m}>{m}</option>)}
                                    </select>
                                  </div>
                                  <button className="rlm-btn rlm-btn-primary" onClick={() => markPaid(selectedTenant, period)}>Save payment</button>
                                  <button className="rlm-btn rlm-btn-ghost" onClick={() => setPayingKey(null)}>Cancel</button>
                                </div>
                                <div style={{ fontSize: 11, color: "#5b6663", marginTop: 6 }}>Choose <strong>GCash</strong> here when the renter paid through GCash — it prints on the Official Receipt and income reports.</div>
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}

// Printable INVOICE for a 1-month advance / security deposit — no rent period needed,
// so admin can bill it the moment money is received, even before the first due date.
function MoveinInvoiceDoc({ tenant, kind, settings }) {
  const cfg = MOVEIN_KINDS[kind];
  const rec = moveinReceipt(tenant, kind);
  const amount = rec ? rec.amount : moveinConfiguredAmount(tenant, kind);
  const paid = rec ? rec.amount : 0;
  const balance = Math.max(amount - paid, 0);
  const docDate = rec?.date || todayISO();
  return (
    <>
      <div className="rlm-printable rlm-card" style={{ maxWidth: 640 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", borderBottom: "2px solid var(--ink)", paddingBottom: 16, marginBottom: 20 }}>
          <div>
            <div style={{ fontFamily: "var(--font-display)", fontSize: 24, fontWeight: 700 }}>INVOICE</div>
            <div style={{ fontSize: 13, fontWeight: 600 }}>{cfg.label}</div>
            <div className="rlm-mono" style={{ fontSize: 12, color: "#5b6663" }}>No. {String(tenant.id || "").toUpperCase().slice(0, 6)}-{cfg.short}</div>
            <div className="rlm-mono" style={{ fontSize: 11, color: "#5b6663" }}>{formatDate(docDate)}</div>
          </div>
          <StatusStamp status={rec ? "paid" : "due"} />
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20, marginBottom: 20, fontSize: 14 }}>
          <div>
            <div className="rlm-label">From</div>
            <div>{settings.landlordName || "—"}</div>
            <div>{settings.landlordAddress || ""}</div>
            <div>{settings.landlordContact || ""}</div>
          </div>
          <div>
            <div className="rlm-label">Billed to</div>
            <div>{tenant.name}{tenant.room ? ` (${tenant.room})` : ""}</div>
            <div>{tenant.address}</div>
            {(tenant.idType || tenant.idNumber) && <div className="rlm-mono" style={{ fontSize: 12 }}>ID: {tenant.idType ? `${tenant.idType} — ` : ""}{tenant.idNumber || "—"}</div>}
            {tenant.contact && <div style={{ fontSize: 12 }}>{tenant.contact}</div>}
            <PrintIdBlock tenant={tenant} compact />
          </div>
        </div>
        <div style={{ display: "flex", gap: 20, marginBottom: 20, fontSize: 14, flexWrap: "wrap" }}>
          <div><div className="rlm-label">Date {rec ? "received" : "issued"}</div>{formatDate(docDate)}</div>
          {rec && <div><div className="rlm-label">Method</div>{rec.method || "—"}</div>}
          {rec?.orNo && <div><div className="rlm-label">OR No.</div><span className="rlm-mono">{rec.orNo}</span></div>}
        </div>
        <table className="rlm-table" style={{ marginBottom: 16 }}>
          <thead><tr><th>Description</th><th style={{ textAlign: "right" }}>Amount</th></tr></thead>
          <tbody>
            <tr><td>{cfg.label}<div style={{ fontSize: 11, color: "#5b6663" }}>{cfg.blurb}</div></td><td className="rlm-mono" style={{ textAlign: "right" }}>{formatMoney(amount, settings.currency)}</td></tr>
            <tr><td style={{ fontWeight: 600 }}>Total due</td><td className="rlm-mono" style={{ textAlign: "right", fontWeight: 600 }}>{formatMoney(amount, settings.currency)}</td></tr>
            <tr><td>Amount paid</td><td className="rlm-mono" style={{ textAlign: "right" }}>{formatMoney(paid, settings.currency)}</td></tr>
            <tr><td style={{ fontWeight: 600 }}>Balance</td><td className="rlm-mono" style={{ textAlign: "right", fontWeight: 600, color: balance > 0 ? "var(--rust)" : "var(--green)" }}>{formatMoney(balance, settings.currency)}</td></tr>
          </tbody>
        </table>
        <p style={{ fontSize: 12, color: "#5b6663" }}>This invoice is system-generated and serves as an official record of the {cfg.label.toLowerCase()} {rec ? "received" : "due"}. {cfg.blurb}</p>
      </div>
      <button className="no-print rlm-btn rlm-btn-primary" style={{ marginTop: 16 }} onClick={() => window.print()}><Printer size={15} /> Print / Save as PDF</button>
    </>
  );
}

// Printable OFFICIAL RECEIPT for a 1-month advance / security deposit — only when recorded.
function MoveinReceiptDoc({ tenant, kind, settings }) {
  const cfg = MOVEIN_KINDS[kind];
  const rec = moveinReceipt(tenant, kind);
  const [orNo, setOrNo] = useState(rec?.orNo || `OR-${cfg.short}-${String(tenant.id || "").slice(0, 4).toUpperCase()}`);
  const [method, setMethod] = useState(rec?.method || "Cash");
  if (!rec) {
    return (
      <div className="rlm-card" style={{ maxWidth: 640, borderColor: "var(--rust)" }}>
        <p style={{ margin: 0, color: "var(--rust)" }}>No {cfg.label.toLowerCase()} receipt recorded yet — record it first in <strong>Payments → Advance / Deposit</strong>, then print the Official Receipt here.</p>
      </div>
    );
  }
  return (
    <>
      <div className="no-print rlm-card" style={{ maxWidth: 480, display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 12 }}>
        <div className="rlm-field" style={{ flex: "1 1 160px", marginBottom: 0 }}><label className="rlm-label">OR No. (editable)</label><input className="rlm-input" value={orNo} onChange={e => setOrNo(e.target.value)} placeholder="OR-2026-0001" /></div>
        <div className="rlm-field" style={{ flex: "1 1 140px", marginBottom: 0 }}><label className="rlm-label">Payment method</label>
          <select className="rlm-select" value={method} onChange={e => setMethod(e.target.value)}>
            {PAYMENT_METHODS.map(m => <option key={m} value={m}>{m}</option>)}
          </select>
        </div>
      </div>
      <div className="rlm-printable rlm-card" style={{ maxWidth: 640, border: "2px solid var(--ink)" }}>
        <div style={{ textAlign: "center", borderBottom: "2px solid var(--ink)", paddingBottom: 12, marginBottom: 16 }}>
          <div style={{ fontFamily: "var(--font-display)", fontSize: 11, letterSpacing: "0.12em", textTransform: "uppercase", color: "#5b6663" }}>BeDa Rooms</div>
          <div style={{ fontFamily: "var(--font-display)", fontSize: 22, fontWeight: 800, letterSpacing: "0.04em" }}>OFFICIAL RECEIPT</div>
          <div style={{ fontSize: 11, color: "#5b6663" }}>{settings.landlordAddress || ""} {settings.landlordContact ? `• ${settings.landlordContact}` : ""}</div>
          {settings.tin && <div style={{ fontSize: 11, color: "#5b6663" }}>TIN: <span className="rlm-mono" style={{ fontWeight: 700 }}>{settings.tin}</span></div>}
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, marginBottom: 12, flexWrap: "wrap", gap: 8 }}>
          <div><span className="rlm-label">OR No.</span> <span className="rlm-mono" style={{ fontWeight: 700 }}>{orNo || rec.orNo || "—"}</span></div>
          <div><span className="rlm-label">Date</span> {formatDate(rec.date)}</div>
        </div>
        <div style={{ background: "#F4F1E7", border: "1px solid var(--line)", borderRadius: 6, padding: "10px 14px", marginBottom: 14, fontSize: 14 }}>
          <div><span className="rlm-label">Received from</span> <strong>{tenant.name}</strong>{tenant.room ? ` — ${tenant.room}` : ""}</div>
          {tenant.address && <div style={{ fontSize: 12, color: "#5b6663" }}>{tenant.address}</div>}
          {(tenant.idType || tenant.idNumber) && <div style={{ fontSize: 12 }}>ID: {tenant.idType ? `${tenant.idType} — ` : ""}{tenant.idNumber || ""}</div>}
          <div style={{ marginTop: 6 }}><span className="rlm-label">Amount</span> <span className="rlm-mono" style={{ fontSize: 18, fontWeight: 700 }}>{formatMoney(rec.amount, settings.currency)}</span> <span style={{ fontSize: 12, color: "#5b6663" }}>paid through {normalizeMethod(method)}</span></div>
          <div style={{ fontSize: 12, fontStyle: "italic", color: "#5b6663", borderTop: "1px dashed var(--line)", marginTop: 8, paddingTop: 6 }}>{pesoWords(rec.amount, settings.currency)}.</div>
        </div>
        <div style={{ fontSize: 13, marginBottom: 10 }}><span className="rlm-label">Payment for</span> {cfg.label} — {cfg.blurb}</div>
        <table className="rlm-table" style={{ marginBottom: 14, fontSize: 12 }}>
          <thead><tr><th>Description</th><th style={{ textAlign: "right" }}>Amount</th></tr></thead>
          <tbody>
            <tr><td>{cfg.label}</td><td className="rlm-mono" style={{ textAlign: "right" }}>{formatMoney(rec.amount, settings.currency)}</td></tr>
            <tr style={{ fontWeight: 700, background: "#F4F1E7" }}><td>Total paid</td><td className="rlm-mono" style={{ textAlign: "right" }}>{formatMoney(rec.amount, settings.currency)}</td></tr>
          </tbody>
        </table>
        <PrintIdBlock tenant={tenant} />
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20, marginTop: 24, fontSize: 12 }}>
          <div style={{ borderTop: "1px solid var(--ink)", paddingTop: 6, textAlign: "center" }}>{settings.landlordName || "Authorized Signature"}<div style={{ fontSize: 10, color: "#5b6663" }}>Collector / Landlord</div></div>
          <div style={{ borderTop: "1px solid var(--ink)", paddingTop: 6, textAlign: "center" }}>{tenant.name}<div style={{ fontSize: 10, color: "#5b6663" }}>Payor</div></div>
        </div>
        <div style={{ fontSize: 10, color: "#5b6663", textAlign: "center", marginTop: 16, borderTop: "1px dashed var(--line)", paddingTop: 8 }}>
          This Official Receipt acknowledges payment received — keep for records.
        </div>
      </div>
      <div className="no-print" style={{ display: "flex", gap: 10, marginTop: 16, flexWrap: "wrap" }}>
        <button className="rlm-btn rlm-btn-primary" onClick={() => window.print()}><Printer size={15} /> Print / Save as PDF</button>
      </div>
    </>
  );
}

// Admin one-stop tab for UPFRONT paperwork: record the advance/deposit the moment
// money is received (even before the first due date) and hand the renter a printed
// invoice + Official Receipt on the spot. (The rental contract separately states the
// advance/deposit obligation — this tab is the proof of payment.)
function MoveinTab({ tenants, settings, selectedTenant, selectedTenantId, setSelectedTenantId, onSaveTenant, showToast }) {
  const kinds = moveinKindsFor(selectedTenant);
  const [views, setViews] = useState({}); // kind -> 'invoice' | 'receipt'
  const viewFor = (k) => views[k] || "invoice";
  return (
    <div>
      <h1 className="rlm-h1 no-print">Deposit / Advance</h1>
      <p className="rlm-sub no-print">Upfront paperwork for money received before the first due date — record the receipt, then print the invoice and Official Receipt to hand to the renter.</p>
      {tenants.length === 0 ? (
        <div className="rlm-card"><p style={{ margin: 0 }}>Add a tenant first.</p></div>
      ) : (
        <>
          <div className="no-print" style={{ marginBottom: 16 }}>
            <TenantPicker tenants={tenants} selectedTenantId={selectedTenantId} setSelectedTenantId={setSelectedTenantId} />
          </div>
          {selectedTenant && kinds.length === 0 && (
            <div className="rlm-card"><p style={{ margin: 0 }}>No advance/deposit configured for <strong>{selectedTenant.name}</strong> — set it in Tenants → Edit tenant → Advance / deposit on move-in.</p></div>
          )}
          {selectedTenant && kinds.length > 0 && (
            <>
              <AdvanceDepositPanel tenant={selectedTenant} settings={settings} onSaveTenant={onSaveTenant} showToast={showToast} />
              {kinds.map(kind => {
                const rec = moveinReceipt(selectedTenant, kind);
                const v = viewFor(kind);
                return (
                  <div key={kind} className="rlm-card" style={{ marginBottom: 16 }}>
                    <div className="no-print" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
                      <strong style={{ fontSize: 15 }}>{MOVEIN_KINDS[kind].label} {rec
                        ? <span style={{ fontSize: 12, fontWeight: 700, color: "var(--green)" }}>✓ RECEIVED</span>
                        : <span style={{ fontSize: 12, fontWeight: 700, color: "var(--brass)" }}>○ PENDING</span>}</strong>
                      <div style={{ display: "flex", gap: 8 }}>
                        <button type="button" className={v === "invoice" ? "rlm-btn rlm-btn-primary" : "rlm-btn rlm-btn-ghost"} style={{ padding: "6px 12px", fontSize: 12 }} onClick={() => setViews(s => ({ ...s, [kind]: "invoice" }))}><FileText size={13} /> Invoice</button>
                        <button type="button" className={v === "receipt" ? "rlm-btn rlm-btn-primary" : "rlm-btn rlm-btn-ghost"} style={{ padding: "6px 12px", fontSize: 12 }} onClick={() => setViews(s => ({ ...s, [kind]: "receipt" }))}><Receipt size={13} /> O.R.</button>
                      </div>
                    </div>
                    {v === "invoice"
                      ? <MoveinInvoiceDoc tenant={selectedTenant} kind={kind} settings={settings} />
                      : <MoveinReceiptDoc tenant={selectedTenant} kind={kind} settings={settings} />}
                  </div>
                );
              })}
            </>
          )}
        </>
      )}
    </div>
  );
}

function InvoiceTab({ tenants, payments, settings, selectedTenant, selectedTenantId, setSelectedTenantId, invoicePeriodKey, setInvoicePeriodKey }) {
  const periods = selectedTenant ? getPeriodsForTenant(selectedTenant) : [];
  const activePeriod = periods.find(p => p.key === invoicePeriodKey) || periods[0];
  const info = selectedTenant && activePeriod ? getPeriodInfo(selectedTenant, payments, activePeriod.year, activePeriod.month, activePeriod.half) : null;
  const balance = info ? Math.max(info.total - info.amountPaid, 0) : 0;
  const moveinKinds = moveinKindsFor(selectedTenant);
  const [docType, setDocType] = useState("rent"); // 'rent' | 'advance' | 'deposit'
  const activeDoc = moveinKinds.includes(docType) ? docType : "rent";

  return (
    <div>
      <h1 className="rlm-h1 no-print">Invoice</h1>
      <p className="rlm-sub no-print">Generate a printable invoice for any period.</p>

      {tenants.length === 0 ? (
        <div className="rlm-card"><p style={{ margin: 0 }}>Add a tenant first to generate an invoice.</p></div>
      ) : (
        <>
          <div className="no-print" style={{ display: "flex", gap: 16, flexWrap: "wrap", marginBottom: 20 }}>
            <TenantPicker tenants={tenants} selectedTenantId={selectedTenantId} setSelectedTenantId={setSelectedTenantId} />
            {selectedTenant && moveinKinds.length > 0 && (
              <div className="rlm-field" style={{ maxWidth: 260 }}>
                <label className="rlm-label">Document</label>
                <select className="rlm-select" value={activeDoc} onChange={e => setDocType(e.target.value)}>
                  <option value="rent">Monthly rent (per period)</option>
                  {moveinKinds.map(k => <option key={k} value={k}>{MOVEIN_KINDS[k].label} — anytime</option>)}
                </select>
              </div>
            )}
            {selectedTenant && activeDoc === "rent" && (
              <div className="rlm-field" style={{ maxWidth: 240 }}>
                <label className="rlm-label">Period</label>
                <select className="rlm-select" value={activePeriod?.key || ""} onChange={e => setInvoicePeriodKey(e.target.value)}>
                  {periods.map(p => <option key={p.key} value={p.key}>{periodDisplayLabel(p.year, p.month, p.half)}</option>)}
                </select>
              </div>
            )}
          </div>

          {selectedTenant && activeDoc !== "rent" ? (
            <MoveinInvoiceDoc tenant={selectedTenant} kind={activeDoc} settings={settings} />
          ) : selectedTenant && info && (
            <>
              <div className="rlm-printable rlm-card" style={{ maxWidth: 640 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", borderBottom: "2px solid var(--ink)", paddingBottom: 16, marginBottom: 20 }}>
                  <div>
                    <div style={{ fontFamily: "var(--font-display)", fontSize: 24, fontWeight: 700 }}>INVOICE</div>
                    <div className="rlm-mono" style={{ fontSize: 12, color: "#5b6663" }}>No. {String(selectedTenant.id||"").toUpperCase().slice(0, 6)}-{activePeriod.key}</div>
                    <div className="rlm-mono" style={{ fontSize: 11, color:"#5b6663" }}>{formatDate(todayISO())}</div>
                  </div>
                  <StatusStamp status={info.status} />
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20, marginBottom: 20, fontSize: 14 }}>
                  <div>
                    <div className="rlm-label">From</div>
                    <div>{settings.landlordName || "—"}</div>
                    <div>{settings.landlordAddress || ""}</div>
                    <div>{settings.landlordContact || ""}</div>
                  </div>
                  <div>
                    <div className="rlm-label">Billed to</div>
                    <div>{selectedTenant.name}{selectedTenant.room ? ` (${selectedTenant.room})` : ""}</div>
                    <div>{selectedTenant.address}</div>
                    {(selectedTenant.idType || selectedTenant.idNumber) && <div className="rlm-mono" style={{ fontSize: 12 }}>ID: {selectedTenant.idType ? `${selectedTenant.idType} — ` : ""}{selectedTenant.idNumber || "—"}</div>}
                    {selectedTenant.contact && <div style={{ fontSize:12 }}>{selectedTenant.contact}</div>}
                    <PrintIdBlock tenant={selectedTenant} compact />
                  </div>
                </div>

                <div style={{ display: "flex", gap: 20, marginBottom: 20, fontSize: 14 }}>
                  <div><div className="rlm-label">Period</div>{periodDisplayLabel(activePeriod.year, activePeriod.month, activePeriod.half)}</div>
                  <div><div className="rlm-label">Due date</div>{formatDate(toISODate(info.dueDate))}</div>
                </div>

                <table className="rlm-table" style={{ marginBottom: 16 }}>
                  <thead><tr><th>Description</th><th style={{ textAlign: "right" }}>Amount</th></tr></thead>
                  <tbody>
                    <tr><td>Monthly rent</td><td className="rlm-mono" style={{ textAlign: "right" }}>{formatMoney(info.base, settings.currency)}</td></tr>
                    {info.recurringFees.map(f => (
                      <tr key={f.id}><td>{f.label}</td><td className="rlm-mono" style={{ textAlign: "right" }}>{formatMoney(f.amount, settings.currency)}</td></tr>
                    ))}
                    {info.charges.map(c => (
                      <tr key={c.id}><td>{c.label}</td><td className="rlm-mono" style={{ textAlign: "right" }}>{formatMoney(c.amount, settings.currency)}</td></tr>
                    ))}
                    {info.interest > 0 && <tr><td>Late interest (1% per day{info.daysLate ? ` × ${info.daysLate} day${info.daysLate === 1 ? "" : "s"}` : ""})</td><td className="rlm-mono" style={{ textAlign: "right", color: "var(--rust)" }}>{formatMoney(info.interest, settings.currency)}</td></tr>}
                    <tr><td style={{ fontWeight: 600 }}>Total due</td><td className="rlm-mono" style={{ textAlign: "right", fontWeight: 600 }}>{formatMoney(info.total, settings.currency)}</td></tr>
                    <tr><td>Amount paid</td><td className="rlm-mono" style={{ textAlign: "right" }}>{formatMoney(info.amountPaid, settings.currency)}</td></tr>
                    <tr><td style={{ fontWeight: 600 }}>Balance</td><td className="rlm-mono" style={{ textAlign: "right", fontWeight: 600, color: balance > 0 ? "var(--rust)" : "var(--green)" }}>{formatMoney(balance, settings.currency)}</td></tr>
                  </tbody>
                </table>

                {info.notes && (
                  <div style={{ fontSize: 12, background: "#F4F1E7", border: "1px solid var(--line)", borderRadius: 4, padding: "8px 12px", marginBottom: 12, whiteSpace: "pre-wrap" }}>
                    <strong>Note:</strong> {info.notes}
                  </div>
                )}
                <p style={{ fontSize: 12, color: "#5b6663" }}>This invoice is system-generated and serves as an official record of the amount due for the period stated above.</p>
              </div>
              <button className="no-print rlm-btn rlm-btn-primary" style={{ marginTop: 16 }} onClick={() => window.print()}><Printer size={15} /> Print / Save as PDF</button>
            </>
          )}
        </>
      )}
    </div>
  );
}

function OfficialReceiptTab({ tenants, payments, settings, selectedTenant, selectedTenantId, setSelectedTenantId, receiptPeriodKey, setReceiptPeriodKey }) {
  const allPeriods = selectedTenant ? getPeriodsForTenant(selectedTenant) : [];
  const paidPeriods = allPeriods.filter(p => {
    const info = getPeriodInfo(selectedTenant, payments, p.year, p.month, p.half);
    return info.status === "paid";
  });
  const activePeriod = paidPeriods.find(p => p.key === receiptPeriodKey) || paidPeriods[0] || allPeriods[0];
  const info = selectedTenant && activePeriod ? getPeriodInfo(selectedTenant, payments, activePeriod.year, activePeriod.month, activePeriod.half) : null;
  const [orNo, setOrNo] = useState("");
  const [method, setMethod] = useState("Cash");
  const moveinKinds = moveinKindsFor(selectedTenant);
  const [docType, setDocType] = useState("rent"); // 'rent' | 'advance' | 'deposit'
  const activeDoc = moveinKinds.includes(docType) ? docType : "rent";
  useEffect(() => {
    if (selectedTenant && activePeriod) {
      const base = `OR-${activePeriod.key}-${String(selectedTenant.id||"").slice(0,4).toUpperCase()}`;
      setOrNo(base);
      // Default the printed method to what was actually recorded (e.g. GCash),
      // admin can still override for reprints.
      setMethod(normalizeMethod(info?.paymentMethod || "Cash"));
    }
  }, [selectedTenant?.id, activePeriod?.key]);
  if (tenants.length === 0) {
    return <div className="rlm-card"><p style={{ margin:0 }}>Add a tenant first to issue a receipt.</p></div>;
  }
  return (
    <div>
      <h1 className="rlm-h1 no-print">Official Receipt</h1>
      <p className="rlm-sub no-print">Issue a BIR-style Official Receipt for <strong>paid</strong> rent — distinct from Invoice (which is a bill). Only paid periods can be receipted.</p>
      <div className="no-print" style={{ display:"flex", gap:16, flexWrap:"wrap", marginBottom:20 }}>
        <TenantPicker tenants={tenants} selectedTenantId={selectedTenantId} setSelectedTenantId={setSelectedTenantId} />
        {selectedTenant && moveinKinds.length > 0 && (
          <div className="rlm-field" style={{ maxWidth: 260 }}>
            <label className="rlm-label">Document</label>
            <select className="rlm-select" value={activeDoc} onChange={e=>setDocType(e.target.value)}>
              <option value="rent">Monthly rent (paid periods)</option>
              {moveinKinds.map(k => <option key={k} value={k}>{MOVEIN_KINDS[k].label} — anytime</option>)}
            </select>
          </div>
        )}
        {selectedTenant && activeDoc === "rent" && (
          <div className="rlm-field" style={{ maxWidth:260 }}>
            <label className="rlm-label">Paid period</label>
            <select className="rlm-select" value={activePeriod?.key || ""} onChange={e=>setReceiptPeriodKey(e.target.value)}>
              {paidPeriods.length === 0 ? <option value="">— No paid periods yet —</option> : paidPeriods.map(p => <option key={p.key} value={p.key}>{periodDisplayLabel(p.year, p.month, p.half)} — {formatMoney(getPeriodInfo(selectedTenant, payments, p.year, p.month, p.half).amountPaid, settings.currency)}</option>)}
            </select>
            {paidPeriods.length === 0 && <div style={{ fontSize:11, color:"var(--rust)", marginTop:4 }}>Mark a period as Paid in Payments first.</div>}
          </div>
        )}
      </div>
      {selectedTenant && activeDoc !== "rent" ? (
        <MoveinReceiptDoc tenant={selectedTenant} kind={activeDoc} settings={settings} />
      ) : selectedTenant && info && (
        <>
          <div className="no-print rlm-card" style={{ maxWidth:480, display:"flex", gap:12, flexWrap:"wrap", marginBottom:12 }}>
            <div className="rlm-field" style={{ flex:"1 1 160px", marginBottom:0 }}><label className="rlm-label">OR No. (editable)</label><input className="rlm-input" value={orNo} onChange={e=>setOrNo(e.target.value)} placeholder="OR-2026-0001" /></div>
            <div className="rlm-field" style={{ flex:"1 1 140px", marginBottom:0 }}><label className="rlm-label">Paid through</label>
              <select className="rlm-select" value={method} onChange={e=>setMethod(e.target.value)}>
                {PAYMENT_METHODS.map(m => <option key={m} value={m}>{m}</option>)}
              </select>
            </div>
          </div>
          {info.paymentMethod && info.status === "paid" && normalizeMethod(info.paymentMethod) !== normalizeMethod(method) && (
            <div className="no-print rlm-card" style={{ maxWidth: 480, borderColor: "var(--brass)", fontSize: 12 }}>Recorded as <strong>paid through {info.paymentMethod}</strong> in Payments — printing now as <strong>{method}</strong>. Change the dropdown back to {info.paymentMethod} to match the record, or re-save the payment in Payments to update it.</div>
          )}
          {info.status !== "paid" ? (
            <div className="rlm-card" style={{ maxWidth:640, borderColor:"var(--rust)" }}>
              <p style={{ margin:0, color:"var(--rust)" }}>This period is not yet paid — receipt can only be issued for <strong>Paid</strong> status. Current: <strong>{info.status}</strong>. Go to Payments → Mark paid.</p>
            </div>
          ) : (
            <div className="rlm-printable rlm-card" style={{ maxWidth:640, border:"2px solid var(--ink)" }}>
              <div style={{ textAlign:"center", borderBottom:"2px solid var(--ink)", paddingBottom:12, marginBottom:16 }}>
                <div style={{ fontFamily:"var(--font-display)", fontSize:11, letterSpacing:"0.12em", textTransform:"uppercase", color:"#5b6663" }}>BeDa Rooms</div>
                <div style={{ fontFamily:"var(--font-display)", fontSize:22, fontWeight:800, letterSpacing:"0.04em" }}>OFFICIAL RECEIPT</div>
                <div style={{ fontSize:11, color:"#5b6663" }}>{settings.landlordName || ""}</div>
                <div style={{ fontSize:11, color:"#5b6663" }}>{settings.landlordAddress || ""} {settings.landlordContact ? `• ${settings.landlordContact}` : ""}</div>
                {settings.tin && <div style={{ fontSize:11, color:"#5b6663" }}>TIN: <span className="rlm-mono" style={{ fontWeight:700 }}>{settings.tin}</span></div>}
              </div>
              <div style={{ display:"flex", justifyContent:"space-between", fontSize:12, marginBottom:12, flexWrap:"wrap", gap:8 }}>
                <div><span className="rlm-label">OR No.</span> <span className="rlm-mono" style={{ fontWeight:700 }}>{orNo || "—"}</span></div>
                <div><span className="rlm-label">Date</span> {formatDate(info.paidDate)}</div>
              </div>
              <div style={{ background:"#F4F1E7", border:"1px solid var(--line)", borderRadius:6, padding:"10px 14px", marginBottom:14, fontSize:14 }}>
                <div><span className="rlm-label">Received from</span> <strong>{selectedTenant.name}</strong>{selectedTenant.room ? ` — ${selectedTenant.room}` : ""}</div>
                {selectedTenant.address && <div style={{ fontSize:12, color:"#5b6663" }}>{selectedTenant.address}</div>}
                {(selectedTenant.idType || selectedTenant.idNumber) && <div style={{ fontSize:12 }}>ID: {selectedTenant.idType ? `${selectedTenant.idType} — ` : ""}{selectedTenant.idNumber || ""}</div>}
                <div style={{ marginTop:6 }}><span className="rlm-label">Amount</span> <span className="rlm-mono" style={{ fontSize:18, fontWeight:700 }}>{formatMoney(info.amountPaid, settings.currency)}</span> <span style={{ fontSize:12, color:"#5b6663" }}>paid through {normalizeMethod(method)}</span></div>
                <div style={{ fontSize:12, fontStyle:"italic", color:"#5b6663", borderTop:"1px dashed var(--line)", marginTop:8, paddingTop:6 }}>{pesoWords(info.amountPaid, settings.currency)}.</div>
              </div>
              <div style={{ fontSize:13, marginBottom:10 }}><span className="rlm-label">Payment for</span> {periodDisplayLabel(activePeriod.year, activePeriod.month, activePeriod.half)} — {info.recurringFees.map(f=>f.label).join(", ") ? `incl. ${info.recurringFees.map(f=>f.label).join(", ")}` : "Monthly rent"}{info.charges.length ? ` + ${info.charges.map(c=>c.label).join(", ")}` : ""}</div>
              <table className="rlm-table" style={{ marginBottom:14, fontSize:12 }}>
                <thead><tr><th>Description</th><th style={{ textAlign:"right" }}>Amount</th></tr></thead>
                <tbody>
                  <tr><td>Rent ({periodDisplayLabel(activePeriod.year, activePeriod.month, activePeriod.half)})</td><td className="rlm-mono" style={{ textAlign:"right" }}>{formatMoney(info.base, settings.currency)}</td></tr>
                  {info.recurringFees.map(f=> <tr key={f.id}><td>{f.label}</td><td className="rlm-mono" style={{ textAlign:"right" }}>{formatMoney(f.amount, settings.currency)}</td></tr>)}
                  {info.charges.map(c=> <tr key={c.id}><td>{c.label}</td><td className="rlm-mono" style={{ textAlign:"right" }}>{formatMoney(c.amount, settings.currency)}</td></tr>)}
                  {info.interest > 0 && <tr><td>Late interest 1% per day{info.daysLate ? ` × ${info.daysLate}d` : ""}</td><td className="rlm-mono" style={{ textAlign:"right" }}>{formatMoney(info.interest, settings.currency)}</td></tr>}
                  <tr style={{ fontWeight:700, background:"#F4F1E7" }}><td>Total paid</td><td className="rlm-mono" style={{ textAlign:"right" }}>{formatMoney(info.amountPaid, settings.currency)}</td></tr>
                </tbody>
              </table>
              <PrintIdBlock tenant={selectedTenant} />
              <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:20, marginTop:24, fontSize:12 }}>
                <div style={{ borderTop:"1px solid var(--ink)", paddingTop:6, textAlign:"center" }}>{settings.landlordName || "Authorized Signature"}<div style={{ fontSize:10, color:"#5b6663" }}>Collector / Landlord</div></div>
                <div style={{ borderTop:"1px solid var(--ink)", paddingTop:6, textAlign:"center" }}>{selectedTenant.name}<div style={{ fontSize:10, color:"#5b6663" }}>Payor</div></div>
              </div>
              <div style={{ fontSize:10, color:"#5b6663", textAlign:"center", marginTop:16, borderTop:"1px dashed var(--line)", paddingTop:8 }}>
                This Official Receipt acknowledges payment received — keep for records. Invoice is a bill (amount due); Receipt is proof of payment.
              </div>
            </div>
          )}
          <div className="no-print" style={{ display:"flex", gap:10, marginTop:16, flexWrap:"wrap" }}>
            <button className="rlm-btn rlm-btn-primary" disabled={info.status !== "paid"} onClick={()=>window.print()}><Printer size={15}/> Print / Save as PDF</button>
            {info.status !== "paid" && <span style={{ fontSize:12, color:"var(--rust)", alignSelf:"center" }}>Print disabled — mark as paid first.</span>}
          </div>
        </>
      )}
    </div>
  );
}

function ContractTab({ tenants, settings, selectedTenant, selectedTenantId, setSelectedTenantId, onSaveTenant, showToast }) {
  const [sigs, setSigs] = useState([]);
  const [savingSig, setSavingSig] = useState(null);
  const tenantId = selectedTenant?.id || null;

  useEffect(() => {
    let cancelled = false;
    if (!tenantId) { setSigs([]); return; }
    listSignatures(tenantId).then(rows => { if (!cancelled) setSigs(rows); });
    return () => { cancelled = true; };
  }, [tenantId]);

  // Effective signature: latest backend row wins (synced), else offline tenant-record copy
  const effLandlord = latestSig(sigs, "landlord") || (selectedTenant?.landlordSig?.name ? { name: selectedTenant.landlordSig.name, image: selectedTenant.landlordSig.image, signed_at: selectedTenant.landlordSig.signedAt } : null);
  const effTenant = latestSig(sigs, "tenant") || (selectedTenant?.tenantSig?.name ? { name: selectedTenant.tenantSig.name, image: selectedTenant.tenantSig.image, signed_at: selectedTenant.tenantSig.signedAt } : null);

  async function handleSaveSig(signer, { name, image }) {
    if (!selectedTenant) return;
    setSavingSig(signer);
    try {
      // 1) Mirror into tenant record (offline-safe, prints even without cloud)
      const field = signer === "landlord" ? "landlordSig" : "tenantSig";
      const sigObj = { name, image, signedAt: todayISO() };
      await onSaveTenant?.({ ...selectedTenant, [field]: sigObj }, { silent: true });
      // 2) Append to backend history table (syncs to renter dashboard)
      try {
        await saveSignature({ tenantId: selectedTenant.id, phone: selectedTenant.contact, signer, name, image });
        const rows = await listSignatures(selectedTenant.id);
        setSigs(rows);
      } catch (e) {
        showToast?.("Signed on this device (backend sync failed: " + (e.message || "offline") + ")");
        return;
      }
      showToast?.(signer === "landlord" ? "Landlord signature saved ✓" : "Tenant signature saved ✓");
    } finally {
      setSavingSig(null);
    }
  }

  return (
    <div>
      <h1 className="rlm-h1 no-print">Contract</h1>
      <p className="rlm-sub no-print">A printable rental agreement, auto-filled with each tenant's details.</p>

      {tenants.length === 0 ? (
        <div className="rlm-card"><p style={{ margin: 0 }}>Add a tenant first to generate a contract.</p></div>
      ) : (
        <>
          <div className="no-print"><TenantPicker tenants={tenants} selectedTenantId={selectedTenantId} setSelectedTenantId={setSelectedTenantId} /></div>

          {selectedTenant && (
            <>
              <div className="rlm-printable rlm-card" style={{ maxWidth: 700, lineHeight: 1.7, fontSize: 14 }}>
                <div style={{ textAlign: "center", fontFamily: "var(--font-display)", fontSize: 22, fontWeight: 700, marginBottom: 4 }}>ROOM RENTAL AGREEMENT</div>
                <div style={{ textAlign: "center", fontSize: 12, color: "#5b6663", marginBottom: 24 }}>Prepared on {formatDate(todayISO())}</div>

                <p>This Room Rental Agreement ("Agreement") is entered into between:</p>
                <p><strong>Landlord:</strong> {settings.landlordName || "_______________________"}, of {settings.landlordAddress || "_______________________"} ("Landlord"), and</p>
                <p><strong>Tenant:</strong> {selectedTenant.name}, holder of {selectedTenant.idType || "valid ID"} number {selectedTenant.idNumber || "_______________________"}, residing at {selectedTenant.address || "_______________________"} ("Tenant").</p>

                <p><strong>1. Term.</strong> This Agreement covers {selectedTenant.room || "the room assigned to the Tenant"} and takes effect on {formatDate(selectedTenant.moveInDate)}, continuing on a month-to-month basis until terminated by either party in accordance with applicable notice requirements.</p>
                <p><strong>2. Rent.</strong> {isSemiMonthly(selectedTenant) ? (
                  <>The Tenant agrees to pay the Landlord a total monthly rent of {formatMoney(selectedTenant.monthlyRent, settings.currency)}, payable in two (2) equal installments of {formatMoney((Number(selectedTenant.monthlyRent) || 0) / 2, settings.currency)} each, due on or before the 15th and the 30th day of each calendar month.</>
                ) : (
                  <>The Tenant agrees to pay the Landlord a monthly rent of {formatMoney(selectedTenant.monthlyRent, settings.currency)}, due on or before the {ordinal(selectedTenant.dueDay)} day of each calendar month.</>
                )}</p>
                {(() => {
                  const depositType = selectedTenant.depositType || "none";
                  let depositClause = null;
                  if (depositType === "advance") depositClause = <>Upon signing, the Tenant shall pay the Landlord a one (1) month advance of {formatMoney(selectedTenant.advanceAmount, settings.currency)}. This advance is <strong>non-refundable but consumable</strong>: it cannot be withdrawn in cash and shall be consumed as payment for the Tenant's last month of stay, applied against the final month's rent. It may not be used for any other month. No separate security deposit is required.</>;
                  else if (depositType === "deposit") depositClause = <>Upon signing, the Tenant shall pay the Landlord a one (1) month security deposit of {formatMoney(selectedTenant.depositAmount, settings.currency)}. This deposit is <strong>non-refundable in cash but consumable</strong>: upon move-out it shall be consumed as payment for the Tenant's remaining dues — final rent (computed proportionately against remaining days), unpaid charges, damage to the premises beyond normal wear and tear, and the ₱500 move-out cleaning fee if the room is left unclean. Any unused consumable value is forfeited; any shortfall must be paid by the Tenant. No advance rent payment is required.</>;
                  else if (depositType === "both") depositClause = <>Upon signing, the Tenant shall pay the Landlord a one (1) month advance of {formatMoney(selectedTenant.advanceAmount, settings.currency)} and a one (1) month security deposit of {formatMoney(selectedTenant.depositAmount, settings.currency)}. Both amounts are <strong>non-refundable in cash but consumable</strong>: they shall be consumed as payment for the Tenant's last month of stay and remaining dues — final rent (computed proportionately against remaining days), unpaid charges, damage beyond normal wear and tear, and the ₱500 move-out cleaning fee if the room is left unclean. Any unused consumable value is forfeited; any shortfall must be paid by the Tenant.</>;
                  else if (depositType === "custom") depositClause = <>Upon signing, the following advance/deposit arrangement applies: {selectedTenant.depositNotes || "as agreed by both parties"}. Any amount paid under this arrangement is non-refundable in cash but consumable against the Tenant's final dues as described above.</>;
                  if (!depositClause) return null;
                  return <p><strong>3. Advance / Security Deposit (Non-Refundable, Consumable).</strong> {depositClause}</p>;
                })()}
                {(selectedTenant.additionalFees || []).length > 0 && (
                  <p><strong>{(selectedTenant.depositType && selectedTenant.depositType !== "none") ? "4" : "3"}. Additional Charges.</strong> In addition to rent, the Tenant agrees to pay the following recurring monthly charges: {selectedTenant.additionalFees.map(f => `${f.label} (${formatMoney(f.amount, settings.currency)})`).join(", ")}. Charges for utilities that vary by usage, such as electricity or water, will be billed separately each month based on actual consumption.</p>
                )}
                {(() => {
                  const hasDeposit = selectedTenant.depositType && selectedTenant.depositType !== "none";
                  const hasFees = (selectedTenant.additionalFees || []).length > 0;
                  const n = 3 + (hasDeposit ? 1 : 0) + (hasFees ? 1 : 0);
                  return (
                    <>
                      <p><strong>{n}. Late Payment.</strong> {isSemiMonthly(selectedTenant) ? (
                        <>As the Tenant follows the twice-a-month installment schedule stated above, no late payment interest shall apply to this Agreement, provided each installment is settled on or before its respective due date.</>
                      ) : (
                        <>If the total amount due is not paid in full by the due date stated above, a late payment interest of one percent (1%) per day of that month's total amount due shall be added for each day payment remains overdue.</>
                      )}</p>
                      <p><strong>{n + 1}. Use of Premises.</strong> The room shall be used solely as a residence for the Tenant and shall not be sublet without the Landlord's prior written consent.</p>
                      <p><strong>{n + 2}. Move-Out Cleanliness.</strong> The Tenant shall return the room clean and in its original condition, fair wear and tear excepted. If the room is left unclean upon move-out or at the end of the rental, a room cleaning fee of {formatMoney(500, settings.currency)} shall be charged to the Tenant, deducted from the consumable advance/deposit or payable directly by the Tenant.</p>
                      <p><strong>{n + 3}. Termination.</strong> Either party may terminate this Agreement by providing written notice at least thirty (30) days in advance.</p>
                    </>
                  );
                })()}

                <PrintIdBlock tenant={selectedTenant} />

                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 40, marginTop: 32 }}>
                  <div>
                    {effLandlord?.image && <img src={effLandlord.image} alt="Landlord signature" style={{ maxWidth: 200, width: "100%", marginBottom: 4 }} />}
                    <div style={{ borderTop: "1px solid var(--ink)", paddingTop: 6 }}>Landlord's Signature</div>
                    <div style={{ fontSize: 12, color: "#5b6663", marginTop: 4 }}>
                      {effLandlord ? <><strong style={{ color: "#1B2A28" }}>{effLandlord.name}</strong> — electronically signed {formatDate((effLandlord.signed_at || "").slice(0, 10))}</> : (settings.landlordName || "")}
                    </div>
                  </div>
                  <div>
                    {effTenant?.image && <img src={effTenant.image} alt="Tenant signature" style={{ maxWidth: 200, width: "100%", marginBottom: 4 }} />}
                    <div style={{ borderTop: "1px solid var(--ink)", paddingTop: 6 }}>Tenant's Signature</div>
                    <div style={{ fontSize: 12, color: "#5b6663", marginTop: 4 }}>
                      {effTenant ? <><strong style={{ color: "#1B2A28" }}>{effTenant.name}</strong> — electronically signed {formatDate((effTenant.signed_at || "").slice(0, 10))}</> : selectedTenant.name}
                    </div>
                  </div>
                </div>
              </div>
              <div className="no-print" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginTop: 16, maxWidth: 700 }}>
                <SignaturePad
                  label="Landlord e-signature"
                  initialName={settings.landlordName || ""}
                  existing={effLandlord}
                  saving={savingSig === "landlord"}
                  onSave={(s) => handleSaveSig("landlord", s)}
                />
                <SignaturePad
                  label="Tenant e-signature (sign in person or renter signs in their dashboard)"
                  initialName={selectedTenant.name || ""}
                  existing={effTenant}
                  saving={savingSig === "tenant"}
                  onSave={(s) => handleSaveSig("tenant", s)}
                />
              </div>
              <div className="no-print" style={{ display: "flex", gap: 10, marginTop: 16, flexWrap: "wrap", alignItems: "center" }}>
                <button className="rlm-btn rlm-btn-primary" onClick={() => window.print()}><Printer size={15} /> Print / Save as PDF</button>
                {(!effLandlord || !effTenant) && <span style={{ fontSize: 12, color: "#5b6663" }}>Tip: both signatures print on the agreement once saved.</span>}
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}

function SettingsTab({ settings, saveSettings, onReset, tenants, payments, onRestore, cloudOn }) {
  const [form, setForm] = useState(settings);
  const [confirmingReset, setConfirmingReset] = useState(false);
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));
  const fileRef = useRef(null);

  useEffect(()=> setForm(settings), [settings]);

  function downloadBackupJSON() {
    const payload = { exportedAt: new Date().toISOString(), version: APP_VERSION, tenants, payments, settings };
    downloadFile(`rental-manager-backup-${todayISO()}.json`, JSON.stringify(payload, null, 2), "application/json");
  }

  function downloadTenantsCSV() {
    const header = ["Name", "Room", "Status", "ID number", "Address", "Contact", "Monthly rent", "Payment frequency", "Due day", "Move-in date", "Move-in month", "Move-in year", "Move-out date", "Tenure (months)", "Tenure (text)", "Length of stay (months)", "Length of stay (years)", "Length of stay (text)", "Billing months ahead", "Deposit type", "Advance amount", "Deposit amount", "Advance received date", "Advance OR no.", "Deposit received date", "Deposit OR no."];
    const rows = tenants.map(t => [
      t.name, t.room, isArchivedTenant(t) ? "Moved out" : "Active", t.idNumber, t.address, t.contact, t.monthlyRent,
      isSemiMonthly(t) ? "Twice a month (15th & 30th)" : "Once a month", t.dueDay, t.moveInDate, t.moveInDate ? MONTHS[Number(String(t.moveInDate).slice(5,7))-1] || "" : "", t.moveInDate ? String(t.moveInDate).slice(0,4) : "", t.moveOutDate || "",
      tenureMonths(t) ?? "", formatTenure(t), t.leaseMonths || "", t.leaseYears || "", leaseLabel(t), billingAheadMonths(t),
      t.depositType, t.advanceAmount, t.depositAmount,
      t.advanceReceipt?.date || "", t.advanceReceipt?.orNo || "",
      t.depositReceipt?.date || "", t.depositReceipt?.orNo || "",
    ]);
    downloadFile(`tenants-${todayISO()}.csv`, toCSV([header, ...rows]), "text/csv;charset=utf-8;");
  }

  return (
    <div>
      <h1 className="rlm-h1">Settings</h1>
      <p className="rlm-sub">Your details appear on every invoice and contract. Works fully offline — install as PWA for best experience.</p>

      <div className="rlm-card" style={{ maxWidth: 480, marginBottom: 20 }}>
        <div className="rlm-field"><label className="rlm-label">Landlord / business name</label><input className="rlm-input" value={form.landlordName} onChange={e => set("landlordName", e.target.value)} placeholder="e.g. BeDa Rooms" /></div>
        <div className="rlm-field"><label className="rlm-label">Address</label><input className="rlm-input" value={form.landlordAddress} onChange={e => set("landlordAddress", e.target.value)} placeholder="Street, Barangay, City" /></div>
        <div className="rlm-field"><label className="rlm-label">Contact number</label><input className="rlm-input" type="tel" value={form.landlordContact} onChange={e => set("landlordContact", e.target.value)} placeholder="09xx xxx xxxx" /></div>
        <div className="rlm-field"><label className="rlm-label">TIN No. (prints on Official Receipt header)</label><input className="rlm-input" value={form.tin || ""} onChange={e => set("tin", e.target.value)} placeholder="e.g. 123-456-789-000" /></div>
        <div className="rlm-field"><label className="rlm-label">Currency symbol</label><input className="rlm-input" style={{ width: 80 }} value={form.currency} onChange={e => set("currency", e.target.value)} /></div>
        <button className="rlm-btn rlm-btn-primary" onClick={() => saveSettings(form)}>Save settings</button>
      </div>

      <div className="rlm-card" style={{ maxWidth: 480, marginBottom: 20 }}>
        <h3 style={{ marginTop: 0, fontFamily: "var(--font-display)" }}>Backup & restore</h3>
        {cloudOn ? (
          <p style={{ fontSize: 13, color: "#2E7D32", background:"#E8F5E9", border:"1px solid #A5D6A7", borderRadius:4, padding:"8px 12px" }}>
            ✓ <strong>Synced to Supabase</strong> — tenants, payments &amp; settings save to your backend, plus ID photos to the <code>renter-ids</code> bucket. This device also keeps an offline copy. Backups below are optional safety copies.
          </p>
        ) : (
          <p style={{ fontSize: 13, color: "#5b6663" }}>
            Everything is stored in this browser only. Download a backup regularly — especially before clearing browser data or switching devices. You can also restore a previous backup below (merges / replaces current data). <strong>Want cloud?</strong> Sign out, then sign in with your Supabase account so data syncs to your backend.
          </p>
        )}
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 12 }}>
          <button className="rlm-btn rlm-btn-ghost" onClick={downloadTenantsCSV} disabled={tenants.length === 0}><Download size={14} /> Tenants (CSV)</button>
          <button className="rlm-btn rlm-btn-ghost" onClick={downloadBackupJSON}><Download size={14} /> Full backup (JSON)</button>
        </div>
        <div style={{ borderTop:"1px solid var(--line)", paddingTop:12, marginTop:4 }}>
          <label className="rlm-label">Restore from backup (JSON)</label>
          <div style={{ display:"flex", gap:8, alignItems:"center", flexWrap:"wrap" }}>
            <input ref={fileRef} type="file" accept=".json,application/json" style={{ fontSize:12 }} onChange={async e=>{
              const f=e.target.files?.[0];
              if(f) { await onRestore(f); e.target.value=""; }
            }} />
            <span style={{ fontSize:11, color:"#5b6663" }}>Will replace tenants/payments/settings after confirmation.</span>
          </div>
          <p style={{ fontSize:11, color:"var(--rust)", marginTop:6 }}>Warning: restoring will overwrite current data. Export a backup first if needed.</p>
        </div>
      </div>

      <div className="rlm-card" style={{ maxWidth: 480, marginBottom:20 }}>
        <h3 style={{ marginTop:0, fontFamily:"var(--font-display)" }}>PWA & Offline</h3>
        <p style={{ fontSize:13, color:"#5b6663" }}>
          This app is installable and works offline. Once installed (Add to Home Screen / Install app), you can open it without internet, and data stays on your device.
        </p>
        <ul style={{ fontSize:12, color:"#5b6663", lineHeight:1.6 }}>
          <li>Offline-ready via Service Worker (precaches UI & fonts)</li>
          <li>Install prompt appears automatically when eligible</li>
          <li>Updates check hourly; you'll see a banner when a new version is ready</li>
          <li>When signed in as Admin, tenants sync to Supabase AND stay cached for offline use</li>
        </ul>
        <div style={{ display:"flex", gap:8, flexWrap:"wrap" }}>
          <button className="rlm-btn rlm-btn-ghost" onClick={()=> window.location.reload()}><RefreshCw size={14}/> Reload</button>
          <button className="rlm-btn rlm-btn-ghost" onClick={async()=>{ try{ await window.storage.clearAllCache(); alert('App cache cleared — your tenants are kept. Reloading…'); location.reload(); } catch(e){ alert('Clear failed: '+e.message); }}}><Trash2 size={14}/> Clear Cache (keeps tenants)</button>
          <button className="rlm-btn rlm-btn-primary" onClick={async()=>{ try{ await window.storage.clearCacheAndOpenNewWindow(); } catch(e){ alert('Clear failed: '+e.message); }}}><RefreshCw size={14}/> Clear Cache & Open New Clean Window</button>
          <button className="rlm-btn rlm-btn-ghost" onClick={()=> { if('serviceWorker' in navigator) navigator.serviceWorker.getRegistrations().then(rs=>rs.forEach(r=>r.unregister())).then(()=>alert('Service workers unregistered — reload to re-install.')); }}><LogOut size={14}/> Unregister SW (debug)</button>
        </div>
        <p style={{ fontSize:11, color:"#5b6663", marginTop:8 }}>Clear Cache removes login tokens, CacheStorage & Service Workers — <strong>your tenants are always kept</strong>. Then opens <code>{location.origin}</code> in a new tab with <code>?clear</code> — use if a new window still shows a stale app version. To delete tenants, use Danger zone below (or restore a backup).</p>
      </div>

      <div className="rlm-card" style={{ maxWidth: 480, borderColor: "var(--rust)" }}>
        <h3 style={{ marginTop: 0, fontFamily: "var(--font-display)" }}>Danger zone</h3>
        <p style={{ fontSize: 13, color: "#5b6663" }}>Permanently delete all tenants, payments, and settings. Consider exporting a backup first.</p>
        {confirmingReset ? (
          <div style={{ display: "flex", gap: 10 }}>
            <button className="rlm-btn rlm-btn-danger" onClick={() => { onReset(); setConfirmingReset(false); }}>Yes, delete everything</button>
            <button className="rlm-btn rlm-btn-ghost" onClick={() => setConfirmingReset(false)}>Cancel</button>
          </div>
        ) : (
          <button className="rlm-btn rlm-btn-danger" onClick={() => setConfirmingReset(true)}><Trash2 size={14} /> Reset all data</button>
        )}
      </div>
    </div>
  );
}
