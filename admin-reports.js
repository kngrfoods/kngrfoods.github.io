// KNGR Foods — Admin: Money & Reports (R6)
// Date range → sales, KNGR earnings, daily chart, top restaurants / dishes / areas,
// restaurant settlements (commission, payable, Mark paid), rider earnings + COD handover,
// Excel (CSV) download.

import { db } from "./firebase.js";
import {
  collection, doc, getDoc, getDocs, setDoc, query, where, serverTimestamp, Timestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { esc, toast, rupees, dateKey, dayLabel } from "./ui.js";
import { getRestaurants } from "./admin-restaurants.js";

let view = null;
let me = null;
let range = { key: "week", from: "", to: "" };
let data = null;     // { orders, paid, cash, settings }

const addDays = (key, n) => { const [y, m, d] = key.split("-").map(Number); return dateKey(new Date(y, m - 1, d + n)); };
const mondayOf = (key) => { const [y, m, d] = key.split("-").map(Number); const t = new Date(y, m - 1, d); const w = (t.getDay() + 6) % 7; return dateKey(new Date(y, m - 1, d - w)); };
const fmtDay = (k) => { const [y, m, d] = k.split("-").map(Number); return new Date(y, m - 1, d).toLocaleDateString("en-IN", { day: "numeric", month: "short" }); };
const orderDay = (o) => o.createdAt?.toDate ? dateKey(o.createdAt.toDate()) : (o.day || "");

function presetRange(key) {
  const t = dateKey();
  if (key === "today") return { key, from: t, to: t };
  if (key === "yesterday") { const y = addDays(t, -1); return { key, from: y, to: y }; }
  if (key === "week") return { key, from: mondayOf(t), to: t };
  if (key === "lastweek") { const m = addDays(mondayOf(t), -7); return { key, from: m, to: addDays(m, 6) }; }
  if (key === "month") return { key, from: t.slice(0, 8) + "01", to: t };
  return range;
}

export function renderReports(el, who) {
  view = el;
  me = who;
  if (!range.from) range = presetRange("week");
  el.innerHTML = `
  <div class="stack">
    <section class="card stack rise">
      <div class="chips" id="rg-pre" style="flex-wrap:wrap">
        ${[["today", "Ivvala"], ["yesterday", "Ninna"], ["week", "Ee vaaram"], ["lastweek", "Last week"], ["month", "Ee nela"]].map(([k, l]) => `<button class="chip" type="button" data-pre="${k}">${l}</button>`).join("")}
      </div>
      <div class="row gap" style="flex-wrap:wrap;align-items:flex-end">
        <div class="stack" style="gap:4px"><label class="label" for="rg-from" style="margin:0">From</label><input id="rg-from" class="input" type="date" max="${dateKey()}"></div>
        <div class="stack" style="gap:4px"><label class="label" for="rg-to" style="margin:0">To</label><input id="rg-to" class="input" type="date" max="${dateKey()}"></div>
        <button id="rg-go" class="btn btn-primary" type="button">Chupinchu</button>
        <span class="grow"></span>
        <button id="dl-orders" class="btn btn-ghost btn-sm" type="button">⬇ Orders Excel</button>
        <button id="dl-settle" class="btn btn-ghost btn-sm" type="button">⬇ Settlement Excel</button>
      </div>
    </section>
    <div id="rp-body" class="stack"><div class="skeleton" style="height:200px"></div></div>
  </div>`;
  const $ = (id) => document.getElementById(id);
  $("rg-pre").addEventListener("click", (e) => {
    const b = e.target.closest("[data-pre]");
    if (!b) return;
    range = presetRange(b.dataset.pre);
    load();
  });
  $("rg-go").addEventListener("click", () => {
    const f = $("rg-from").value, t = $("rg-to").value;
    if (!f || !t || f > t) return toast("Sariaina dates select cheyandi", "bad");
    range = { key: "custom", from: f, to: t };
    load();
  });
  $("dl-orders").addEventListener("click", downloadOrders);
  $("dl-settle").addEventListener("click", downloadSettlement);
  $("rp-body").addEventListener("click", onBodyClick);
  $("rp-body").addEventListener("change", onBodyChange);
  load();
}

async function load() {
  const $ = (id) => document.getElementById(id);
  if (!$("rp-body")) return;
  $("rg-from").value = range.from;
  $("rg-to").value = range.to;
  document.querySelectorAll("#rg-pre [data-pre]").forEach((b) => b.classList.toggle("on", b.dataset.pre === range.key));
  $("rp-body").innerHTML = `<div class="skeleton" style="height:200px"></div>`;
  const [fy, fm, fd] = range.from.split("-").map(Number);
  const [ty, tm, td] = range.to.split("-").map(Number);
  try {
    const [os, ps, cs, st] = await Promise.all([
      getDocs(query(collection(db, "orders"), where("createdAt", ">=", Timestamp.fromDate(new Date(fy, fm - 1, fd))), where("createdAt", "<", Timestamp.fromDate(new Date(ty, tm - 1, td + 1))))),
      getDocs(collection(db, "settlements")).catch(() => null),
      getDocs(collection(db, "codHandover")).catch(() => null),
      getDoc(doc(db, "settings", "app")).catch(() => null)
    ]);
    data = {
      orders: os.docs.map((d) => ({ id: d.id, ...d.data() })),
      paid: ps ? Object.fromEntries(ps.docs.map((d) => [d.id, d.data()])) : {},
      cash: cs ? Object.fromEntries(cs.docs.map((d) => [d.id, d.data()])) : {},
      settings: st && st.exists() ? st.data() : {}
    };
    paint();
  } catch (ex) {
    console.error(ex);
    $("rp-body").innerHTML = `<div class="soon">Load avvaledhu: ${esc(ex.code || ex.message)}</div>`;
  }
}

// ---------------------------------------------------------------------
// Numbers
// ---------------------------------------------------------------------
function commissionOf(rid) {
  const r = getRestaurants().find((x) => x.id === rid);
  return Number((r && r.commission) ?? 10);
}
function calc() {
  const all = data.orders;
  const ok = all.filter((o) => o.status === "delivered");
  const bad = all.filter((o) => ["rejected", "cancelled"].includes(o.status));
  const sum = (arr, f) => arr.reduce((a, o) => a + Number(f(o) || 0), 0);
  const riderPay = Number(data.settings.riderPay || 0);
  const commission = Math.round(sum(ok, (o) => Number(o.itemTotal || 0) * commissionOf(o.restaurantId) / 100));
  const delivery = sum(ok, (o) => o.deliveryCharge);
  const packing = sum(ok, (o) => o.packingCharge);
  const discount = sum(ok, (o) => o.discount);
  const riders = Math.round(ok.length * riderPay);
  return {
    all, ok, bad,
    sales: sum(ok, (o) => o.total),
    itemValue: sum(ok, (o) => o.itemTotal),
    tax: sum(ok, (o) => o.tax),
    commission, delivery, packing, discount, riders, riderPay,
    net: commission + delivery + packing - discount - riders,
    avg: ok.length ? Math.round(sum(ok, (o) => o.total) / ok.length) : 0
  };
}

function restaurantRows(c) {
  const by = {};
  c.ok.forEach((o) => {
    const k = o.restaurantId;
    by[k] ||= { rid: k, name: o.restaurantName, n: 0, items: 0 };
    by[k].n++;
    by[k].items += Number(o.itemTotal || 0);
  });
  return Object.values(by).map((r) => {
    const pct = commissionOf(r.rid);
    const com = Math.round(r.items * pct / 100);
    return { ...r, pct, com, payable: r.items - com, key: `${r.rid}_${range.from}_${range.to}` };
  }).sort((a, b) => b.items - a.items);
}

function riderRows(c) {
  const by = {};
  c.ok.forEach((o) => {
    const k = o.assignedTo || o.deliveredBy || "—";
    by[k] ||= { email: k, name: o.assignedName || o.deliveredBy || k, n: 0, cod: 0, km: 0 };
    by[k].n++;
    if (o.paymentMethod === "cod") by[k].cod += Number(o.codCollected ?? o.total ?? 0);
    by[k].km += Number(o.areaKm || 0);
  });
  return Object.values(by).map((r) => ({ ...r, pay: Math.round(r.n * c.riderPay), key: `${r.email.replace(/[^a-z0-9]/gi, "_")}_${range.from}_${range.to}` })).sort((a, b) => b.n - a.n);
}

// ---------------------------------------------------------------------
// Paint
// ---------------------------------------------------------------------
function paint() {
  const body = document.getElementById("rp-body");
  if (!body) return;
  const c = calc();
  const days = [];
  for (let k = range.from; k <= range.to && days.length < 62; k = addDays(k, 1)) days.push(k);
  const perDay = days.map((k) => {
    const os = c.ok.filter((o) => orderDay(o) === k);
    return { k, n: os.length, v: os.reduce((a, o) => a + Number(o.total || 0), 0) };
  });
  const top = (map, n = 6) => Object.entries(map).sort((a, b) => b[1] - a[1]).slice(0, n);
  const byRest = {}, byDish = {}, byArea = {}, bySlot = {};
  c.ok.forEach((o) => {
    byRest[o.restaurantName] = (byRest[o.restaurantName] || 0) + Number(o.itemTotal || 0);
    (o.items || []).forEach((i) => { byDish[i.name] = (byDish[i.name] || 0) + Number(i.qty || 0); });
    const a = o.area || "—";
    byArea[a] = (byArea[a] || 0) + 1;
    const s = o.slot ? o.slot.label : "ASAP";
    bySlot[s] = (bySlot[s] || 0) + 1;
  });
  const rests = restaurantRows(c);
  const riders = riderRows(c);
  const label = range.from === range.to ? dayLabel(range.from) + " (" + fmtDay(range.from) + ")" : `${fmtDay(range.from)} – ${fmtDay(range.to)}`;

  body.innerHTML = `
  <h2 class="h2" style="margin:0">${esc(label)}</h2>
  <div class="grid stats-4">
    <div class="card"><p class="muted">Delivered orders</p><div class="stat">${c.ok.length}</div><p class="muted" style="margin:4px 0 0">${c.bad.length} cancel / reject · avg ${rupees(c.avg)}</p></div>
    <div class="card"><p class="muted">Total sales (customers kattindhi)</p><div class="stat">${rupees(c.sales)}</div><p class="muted" style="margin:4px 0 0">Food value ${rupees(c.itemValue)}</p></div>
    <div class="card"><p class="muted">Restaurants ki ivvali</p><div class="stat">${rupees(c.itemValue - c.commission)}</div></div>
    <div class="card card-dark"><p class="muted">KNGR Foods net earnings</p><div class="stat">${rupees(c.net)}</div></div>
  </div>

  <div class="grid" style="align-items:start">
    <section class="card rise">
      <h2 class="h3">KNGR earnings lekka</h2>
      <div class="bill-row"><span>Commission (restaurants nunchi)</span><span>${rupees(c.commission)}</span></div>
      <div class="bill-row"><span>Delivery charges</span><span>${rupees(c.delivery)}</span></div>
      <div class="bill-row"><span>Packing charges</span><span>${rupees(c.packing)}</span></div>
      <div class="bill-row save" style="color:#B91C1C"><span>Coupons / discounts</span><span>− ${rupees(c.discount)}</span></div>
      <div class="bill-row" style="color:#B91C1C"><span>Rider pay (${c.ok.length} × ${rupees(c.riderPay)})</span><span>− ${rupees(c.riders)}</span></div>
      <div class="bill-row total"><span>Net (petrol, phone kharchu mundu)</span><span>${rupees(c.net)}</span></div>
      ${c.tax ? `<p class="muted" style="margin:6px 0 0;font-size:12px">GST collected ${rupees(c.tax)} — govt ki kattali (CA ni adagandi).</p>` : ""}
      <div class="row gap" style="margin-top:8px;align-items:center">
        <label class="label" for="rp-pay" style="margin:0">Rider pay per delivery ₹</label>
        <input id="rp-pay" class="input" type="number" min="0" max="200" value="${c.riderPay}" style="max-width:90px">
        <span class="muted" style="margin:0;font-size:12px">(friends ki 0 pettochu)</span>
      </div>
    </section>

    <section class="card rise d1">
      <h2 class="h3">Roju sales</h2>
      ${barsV(perDay)}
      <p class="muted" style="margin:6px 0 0;font-size:12px">${Object.entries(bySlot).map(([k, v]) => `${esc(k)}: ${v} orders`).join(" · ") || "—"}</p>
    </section>
  </div>

  <div class="grid" style="align-items:start">
    <section class="card rise d1"><h2 class="h3">🏆 Top restaurants (food value)</h2>${barsH(top(byRest), (v) => rupees(v))}</section>
    <section class="card rise d1"><h2 class="h3">🍛 Top dishes (plates)</h2>${barsH(top(byDish), (v) => v + " plates")}</section>
    <section class="card rise d2"><h2 class="h3">📍 Areas (orders)</h2>${barsH(top(byArea, 8), (v) => v + " orders")}</section>
  </div>

  <section class="card rise d2">
    <h2 class="h3">🧾 Restaurant settlement</h2>
    <p class="muted" style="margin:0 0 8px;font-size:13px">Delivered orders maatrame. Payable = food value − commission. Coupon discount KNGR bharisthundhi, restaurant ki full ivvali.</p>
    <div class="tbl-wrap"><table class="tbl">
      <thead><tr><th>Restaurant</th><th class="r">Orders</th><th class="r">Food value</th><th class="r">Commission</th><th class="r">Ivvali</th><th>Status</th></tr></thead>
      <tbody>${rests.map((r) => {
        const p = data.paid[r.key];
        return `<tr><td>${esc(r.name)}</td><td class="r">${r.n}</td><td class="r">${rupees(r.items)}</td><td class="r">${rupees(r.com)} <small class="muted">(${r.pct}%)</small></td><td class="r"><b>${rupees(r.payable)}</b></td>
          <td>${p ? `<span class="badge badge-delivery">✓ Paid ${esc(p.mode || "")}</span> <small class="muted">${esc(p.by || "")}</small>` : `<span class="row" style="gap:4px;flex-wrap:nowrap"><select class="input input-sm" data-mode="${esc(r.key)}" aria-label="Payment mode"><option>UPI</option><option>Cash</option><option>Bank</option></select><button class="btn btn-ok btn-sm" type="button" data-paid="${esc(r.key)}">Paid</button></span>`}</td></tr>`;
      }).join("") || `<tr><td colspan="6" class="muted">Ee dates lo delivered orders levu.</td></tr>`}</tbody>
      ${rests.length ? `<tfoot><tr><td>Total</td><td class="r">${rests.reduce((a, r) => a + r.n, 0)}</td><td class="r">${rupees(c.itemValue)}</td><td class="r">${rupees(c.commission)}</td><td class="r"><b>${rupees(c.itemValue - c.commission)}</b></td><td></td></tr></tfoot>` : ""}
    </table></div>
  </section>

  <section class="card rise d3">
    <h2 class="h3">🛵 Riders — deliveries, COD cash</h2>
    <div class="tbl-wrap"><table class="tbl">
      <thead><tr><th>Rider</th><th class="r">Deliveries</th><th class="r">Approx km</th><th class="r">COD cash</th><th class="r">Pay</th><th>Cash Admin ki ichara?</th></tr></thead>
      <tbody>${riders.map((r) => {
        const h = data.cash[r.key];
        return `<tr><td>${esc(r.name)}</td><td class="r">${r.n}</td><td class="r">${Math.round(r.km * 2)}</td><td class="r"><b>${rupees(r.cod)}</b></td><td class="r">${rupees(r.pay)}</td>
          <td>${h ? `<span class="badge badge-delivery">✓ ${rupees(h.amount)} teesukunnam</span>` : r.cod ? `<button class="btn btn-ok btn-sm" type="button" data-cash="${esc(r.key)}" data-amt="${r.cod}" data-name="${esc(r.name)}">✓ Cash received</button>` : "—"}</td></tr>`;
      }).join("") || `<tr><td colspan="6" class="muted">Deliveries levu.</td></tr>`}</tbody>
    </table></div>
    <p class="muted" style="margin:6px 0 0;font-size:12px">Approx km = area dooram × 2 (velli raavadam). Petrol lekka kosam.</p>
  </section>`;
}

// Vertical bars (roju sales) — okka series, hover lo value
function barsV(rows) {
  if (!rows.length || !rows.some((r) => r.v)) return `<p class="muted">Ee dates lo sales levu.</p>`;
  const max = Math.max(...rows.map((r) => r.v), 1);
  const showEvery = Math.ceil(rows.length / 10);
  return `
  <div class="vbars" role="img" aria-label="Roju sales chart">
    ${rows.map((r, i) => `
      <div class="vb" tabindex="0" title="${esc(fmtDay(r.k))}: ${rupees(r.v)} · ${r.n} orders">
        <span class="vb-tip">${esc(fmtDay(r.k))}<br><b>${rupees(r.v)}</b> · ${r.n}</span>
        <span class="vb-bar" style="height:${Math.max(r.v ? 3 : 0, Math.round((r.v / max) * 100))}%"></span>
        <span class="vb-x">${i % showEvery === 0 ? esc(fmtDay(r.k).split(" ")[0]) : ""}</span>
      </div>`).join("")}
  </div>
  <table class="sr-only"><caption>Roju sales</caption><tr><th>Date</th><th>Sales</th><th>Orders</th></tr>${rows.map((r) => `<tr><td>${esc(r.k)}</td><td>${r.v}</td><td>${r.n}</td></tr>`).join("")}</table>`;
}

// Horizontal bars (top lists)
function barsH(rows, fmt) {
  if (!rows.length) return `<p class="muted">Data ledhu.</p>`;
  const max = Math.max(...rows.map((r) => r[1]), 1);
  return `<div class="hbars">${rows.map(([k, v]) => `
    <div class="hb" title="${esc(k)}: ${esc(fmt(v))}">
      <div class="hb-top"><span>${esc(k)}</span><b>${esc(fmt(v))}</b></div>
      <div class="hb-track"><span style="width:${Math.max(2, Math.round((v / max) * 100))}%"></span></div>
    </div>`).join("")}</div>`;
}

// ---------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------
async function onBodyClick(e) {
  const b = e.target.closest("button");
  if (!b) return;
  try {
    if (b.dataset.paid) {
      const r = restaurantRows(calc()).find((x) => x.key === b.dataset.paid);
      const mode = (document.querySelector(`[data-mode="${CSS.escape(r.key)}"]`) || {}).value || "UPI";
      if (!window.confirm(`${r.name} ki ${rupees(r.payable)} (${mode}) ichara?`)) return;
      b.disabled = true;
      const rec = { rid: r.rid, name: r.name, from: range.from, to: range.to, orders: r.n, items: r.items, commission: r.com, pct: r.pct, amount: r.payable, mode, by: me.name || me.email, paidAt: serverTimestamp() };
      await setDoc(doc(db, "settlements", r.key), rec);
      data.paid[r.key] = rec;
      toast(`${r.name} settlement saved ✓`);
      paint();
    } else if (b.dataset.cash) {
      const amt = Number(b.dataset.amt);
      if (!window.confirm(`${b.dataset.name} nunchi ${rupees(amt)} cash teesukunnara?`)) return;
      b.disabled = true;
      const rec = { rider: b.dataset.name, from: range.from, to: range.to, amount: amt, by: me.name || me.email, at: serverTimestamp() };
      await setDoc(doc(db, "codHandover", b.dataset.cash), rec);
      data.cash[b.dataset.cash] = rec;
      toast("Cash received ✓");
      paint();
    }
  } catch (ex) {
    toast("Save avvaledhu: " + (ex.code === "permission-denied" ? "permission ledhu (Admin maatrame / rules Publish?)" : ex.code || ex.message), "bad");
    b.disabled = false;
  }
}

async function onBodyChange(e) {
  if (e.target.id !== "rp-pay") return;
  const v = Math.max(0, Math.round(Number(e.target.value || 0)));
  try {
    await setDoc(doc(db, "settings", "app"), { riderPay: v, updatedAt: serverTimestamp() }, { merge: true });
    data.settings.riderPay = v;
    toast("Rider pay saved ✓");
    paint();
  } catch (ex) { toast("Save avvaledhu: " + (ex.code || ex.message), "bad"); }
}

// ---------------------------------------------------------------------
// Excel (CSV) downloads — Excel / Google Sheets lo open avuthundhi
// ---------------------------------------------------------------------
function csvDownload(name, rows) {
  const cell = (v) => {
    const s = v == null ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const text = "\ufeff" + rows.map((r) => r.map(cell).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function downloadOrders() {
  if (!data) return;
  const rows = [["Date", "Time", "Order No", "Status", "Restaurant", "Customer", "Phone", "Area", "Items", "Food value", "Delivery", "Packing", "Tax", "Coupon", "Discount", "Total", "Payment", "Rider", "Slot", "Trip"]];
  [...data.orders].sort((a, b) => (a.createdAt?.seconds || 0) - (b.createdAt?.seconds || 0)).forEach((o) => {
    const t = o.createdAt?.toDate ? o.createdAt.toDate() : null;
    rows.push([
      t ? dateKey(t) : "", t ? t.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }) : "", o.orderNo, o.status, o.restaurantName, o.customerName, o.phone, o.area || "",
      (o.items || []).map((i) => `${i.name} x${i.qty}`).join("; "), o.itemTotal, o.deliveryCharge, o.packingCharge || 0, o.tax || 0, o.couponCode || "", o.discount || 0, o.total,
      o.paymentMethod, o.assignedName || o.deliveredBy || "", o.slot ? `${o.slot.label} ${o.slot.date}` : "", o.trip ? o.trip.no : ""
    ]);
  });
  csvDownload(`KNGR orders ${range.from} to ${range.to}.csv`, rows);
}

function downloadSettlement() {
  if (!data) return;
  const c = calc();
  const rows = [["KNGR Foods settlement", `${range.from} to ${range.to}`], [], ["Restaurant", "Orders", "Food value", "Commission %", "Commission", "Payable", "Paid?"]];
  restaurantRows(c).forEach((r) => rows.push([r.name, r.n, r.items, r.pct, r.com, r.payable, data.paid[r.key] ? `Paid (${data.paid[r.key].mode})` : "Pending"]));
  rows.push([], ["Rider", "Deliveries", "COD cash", "Pay", "Cash received?"]);
  riderRows(c).forEach((r) => rows.push([r.name, r.n, r.cod, r.pay, data.cash[r.key] ? "Yes" : "No"]));
  rows.push([], ["Summary"], ["Delivered orders", c.ok.length], ["Total sales", c.sales], ["Commission", c.commission], ["Delivery charges", c.delivery], ["Packing", c.packing], ["Discounts", -c.discount], ["Rider pay", -c.riders], ["KNGR net", c.net]);
  csvDownload(`KNGR settlement ${range.from} to ${range.to}.csv`, rows);
}
