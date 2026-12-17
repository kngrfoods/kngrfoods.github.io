// KNGR Foods — Admin: Customer care (R5)
// Complaints → reply + sorry coupon / refund record, Referral rewards, Today birthdays,
// Customer search + block (COD misuse), Recent reviews.

import { db } from "./firebase.js";
import {
  collection, doc, getDoc, getDocs, setDoc, updateDoc, onSnapshot, query, where, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { esc, toast, rupees, formatPhone, dateKey, isValidIndianMobile } from "./ui.js";

let view = null;
let me = null;
let complaints = [];
let unsub = null;
let filter = "open";

const plusDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return dateKey(d); };
const rnd = (n) => Array.from({ length: n }, () => "ABCDEFGHJKMNPQRSTUVWXYZ23456789"[Math.floor(Math.random() * 31)]).join("");
const ago = (c) => c.createdAt?.toDate ? c.createdAt.toDate().toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "";
const waTo = (phone, msg) => `https://wa.me/${String(phone || "").replace(/\D/g, "")}?text=${encodeURIComponent(msg)}`;

// Okka customer ki maatrame pani chese coupon (sorry / referral / birthday)
async function personalCoupon(uid, prefix, value, text, days = 30) {
  const code = prefix + rnd(5);
  await setDoc(doc(db, "coupons", code), {
    code, text, type: "flat", value: Number(value), minOrder: 0, maxDiscount: 0, rid: "",
    expires: plusDays(days), perUser: 1, firstOnly: false, show: true, active: true, uid, updatedAt: serverTimestamp()
  });
  return code;
}

export function renderCare(el, who) {
  view = el;
  me = who;
  el.innerHTML = `
  <div class="stack">
    <section class="card stack rise">
      <div class="row" style="justify-content:space-between;gap:10px;flex-wrap:wrap">
        <h2 class="h3" style="margin:0">🆘 Complaints</h2>
        <div class="chips" id="cp-filter">
          <button class="chip" type="button" data-f="open">Open</button>
          <button class="chip" type="button" data-f="resolved">Resolved</button>
          <button class="chip" type="button" data-f="all">All</button>
        </div>
      </div>
      <div id="cp-list" class="stack" style="gap:10px"></div>
    </section>

    <div class="grid" style="align-items:start">
      <section class="card stack rise d1">
        <h2 class="h3" style="margin:0">🎁 Referral rewards</h2>
        <p class="muted" style="margin:0;font-size:13px">Friend code tho first order deliver ayina vaallu. "Reward ivvu" nokkithe iddariki coupon create avuthundhi.</p>
        <div id="ref-list" class="stack" style="gap:8px"><div class="skeleton" style="height:50px"></div></div>
      </section>
      <section class="card stack rise d1">
        <h2 class="h3" style="margin:0">🎂 Ivvala birthdays</h2>
        <div class="row gap"><label class="label" for="bd-amt" style="margin:0">Gift ₹</label><input id="bd-amt" class="input" type="number" min="10" max="200" value="50" style="max-width:100px"></div>
        <div id="bd-list" class="stack" style="gap:8px"><div class="skeleton" style="height:50px"></div></div>
      </section>
    </div>

    <div class="grid" style="align-items:start">
      <section class="card stack rise d2">
        <h2 class="h3" style="margin:0">🔍 Customer search / block</h2>
        <div class="phone-row"><span class="phone-cc">+91</span>
          <input id="cs-ph" class="input" type="tel" inputmode="numeric" maxlength="10" placeholder="Customer mobile"></div>
        <button id="cs-go" class="btn btn-primary" type="button">Search</button>
        <div id="cs-out" class="stack" style="gap:8px"></div>
      </section>
      <section class="card stack rise d2">
        <h2 class="h3" style="margin:0">⭐ Recent reviews</h2>
        <div id="rv-admin" class="stack" style="gap:8px"><div class="skeleton" style="height:50px"></div></div>
      </section>
    </div>
  </div>`;

  document.getElementById("cp-filter").addEventListener("click", (e) => {
    const b = e.target.closest("[data-f]");
    if (!b) return;
    filter = b.dataset.f;
    paintComplaints();
  });
  document.getElementById("cp-list").addEventListener("click", onComplaintClick);
  document.getElementById("cs-ph").addEventListener("input", (e) => { e.target.value = e.target.value.replace(/\D/g, "").slice(0, 10); });
  document.getElementById("cs-go").addEventListener("click", searchCustomer);
  document.getElementById("cs-out").addEventListener("click", onCustomerClick);
  document.getElementById("ref-list").addEventListener("click", onRefClick);
  document.getElementById("bd-list").addEventListener("click", onBdayClick);

  if (unsub) unsub();
  unsub = onSnapshot(collection(db, "complaints"), (s) => {
    complaints = s.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (b.createdAt?.seconds || 9e12) - (a.createdAt?.seconds || 9e12));
    paintComplaints();
  }, (ex) => toast("Complaints load avvaledhu: " + (ex.code || ex.message), "bad"));
  loadReferrals();
  loadBirthdays();
  loadReviews();
}

export function openComplaintsCount() { return complaints.filter((c) => c.status !== "resolved").length; }

// ---------------- Complaints ----------------
function paintComplaints() {
  const el = document.getElementById("cp-list");
  if (!el) return;
  document.querySelectorAll("#cp-filter [data-f]").forEach((b) => b.classList.toggle("on", b.dataset.f === filter));
  const list = complaints.filter((c) => filter === "all" || (filter === "open" ? c.status !== "resolved" : c.status === "resolved"));
  if (!list.length) { el.innerHTML = `<div class="soon">${filter === "open" ? "Open complaints levu 🎉" : "Ee list lo emi levu."}</div>`; return; }
  el.innerHTML = list.map((c) => `
    <article class="cmp-admin ${c.status === "resolved" ? "ok" : ""}" data-id="${esc(c.id)}">
      <div class="row" style="justify-content:space-between;gap:8px;flex-wrap:wrap">
        <div><b>#${esc(c.orderNo)} · ${esc(c.type)}</b>
          <div class="muted" style="margin:0;font-size:12px">${esc(ago(c))} · ${esc(c.restaurantName)} · bill ${rupees(c.total)}</div></div>
        <span class="badge ${c.status === "resolved" ? "badge-delivery" : "badge-restaurant"}">${c.status === "resolved" ? "Resolved" : "Open"}</span>
      </div>
      <p style="margin:6px 0">"${esc(c.text)}"</p>
      <div class="row gap" style="flex-wrap:wrap">
        <span>${esc(c.name)}</span>
        <a class="btn btn-ghost btn-sm" href="tel:${esc(c.phone)}">📞 ${esc(formatPhone(c.phone))}</a>
        <a class="btn btn-ghost btn-sm" href="${waTo(c.phone, `Namaskaram ${c.name || ""}, KNGR Foods nunchi. Mee order #${c.orderNo} complaint gurinchi…`)}" target="_blank" rel="noopener">💬 WhatsApp</a>
      </div>
      ${c.status === "resolved" ? `
        <p class="muted" style="margin:6px 0 0;font-size:13px">Reply: ${esc(c.reply || "—")}${c.couponCode ? ` · Coupon <b>${esc(c.couponCode)}</b>` : ""}${c.refundAmount ? ` · Refund ${rupees(c.refundAmount)} (${esc(c.refundNote || "")})` : ""} · by ${esc(c.resolvedBy || "")}</p>
        <button class="btn btn-ghost btn-sm" type="button" data-reopen>Reopen</button>` : `
        <label class="label" for="rp-${esc(c.id)}">Customer ki reply</label>
        <input id="rp-${esc(c.id)}" class="input" maxlength="200" placeholder="e.g. Sorry! Restaurant ki cheppamu, next time jaagratha.">
        <div class="row-2">
          <div class="stack"><label class="label" for="ac-${esc(c.id)}">Action</label>
            <select id="ac-${esc(c.id)}" class="input">
              <option value="none">Reply maatrame</option>
              <option value="coupon">Sorry coupon ivvu</option>
              <option value="refund">Refund ichamu (cash / UPI)</option>
            </select></div>
          <div class="stack"><label class="label" for="am-${esc(c.id)}">Amount ₹</label>
            <input id="am-${esc(c.id)}" class="input" type="number" min="0" max="2000" value="30"></div>
        </div>
        <button class="btn btn-primary" type="button" data-resolve>✓ Resolve</button>`}
    </article>`).join("");
}

async function onComplaintClick(e) {
  const b = e.target.closest("button");
  if (!b) return;
  const card = b.closest("[data-id]");
  const c = complaints.find((x) => x.id === card.dataset.id);
  if (!c) return;
  try {
    if (b.dataset.reopen !== undefined) {
      await updateDoc(doc(db, "complaints", c.id), { status: "open", updatedAt: serverTimestamp() });
      return toast("Reopened");
    }
    if (b.dataset.resolve === undefined) return;
    const reply = document.getElementById("rp-" + c.id).value.trim();
    const act = document.getElementById("ac-" + c.id).value;
    const amt = Math.round(Number(document.getElementById("am-" + c.id).value || 0));
    if (!reply) return toast("Customer ki chinna reply raayandi", "bad");
    if (act !== "none" && !(amt > 0)) return toast("Amount ivvandi", "bad");
    b.disabled = true;
    const data = { status: "resolved", reply, resolvedAt: serverTimestamp(), resolvedBy: me.name || me.email, updatedAt: serverTimestamp() };
    if (act === "coupon") data.couponCode = await personalCoupon(c.uid, "SORRY", amt, `Sorry coupon (#${c.orderNo})`);
    if (act === "refund") { data.refundAmount = amt; data.refundNote = "Cash / UPI"; }
    await updateDoc(doc(db, "complaints", c.id), data);
    toast(data.couponCode ? `Resolved · coupon ${data.couponCode} customer ki kanipisthundhi` : "Resolved ✓");
  } catch (ex) {
    console.error(ex);
    toast("Avvaledhu: " + (ex.code === "permission-denied" ? "permission ledhu (Admin maatrame / rules Publish?)" : ex.code || ex.message), "bad");
    b.disabled = false;
  }
}

// ---------------- Referral rewards ----------------
let refOrders = [];
async function loadReferrals() {
  const el = document.getElementById("ref-list");
  try {
    const snap = await getDocs(query(collection(db, "orders"), where("refCode", ">", "")));
    refOrders = snap.docs.map((d) => ({ id: d.id, ...d.data() })).filter((o) => o.status === "delivered" && !o.refRewarded);
  } catch (ex) { refOrders = []; console.warn(ex); }
  if (!el) return;
  el.innerHTML = refOrders.length ? refOrders.map((o) => `
    <div class="list-row">
      <div class="meta"><strong>${esc(o.customerName)}</strong><span class="muted" style="margin:0;font-size:13px">Code ${esc(o.refCode)} · first order #${esc(o.orderNo)} delivered</span></div>
      <button class="btn btn-ok btn-sm" type="button" data-ref="${esc(o.id)}">Reward ivvu</button>
    </div>`).join("") : `<p class="muted" style="margin:0">Pending rewards levu.</p>`;
}
async function onRefClick(e) {
  const b = e.target.closest("[data-ref]");
  if (!b) return;
  const o = refOrders.find((x) => x.id === b.dataset.ref);
  if (!o) return;
  b.disabled = true;
  try {
    const app = await getDoc(doc(db, "settings", "app")).catch(() => null);
    const amt = Number((app && app.exists() && app.data().referReward) || 30);
    const c1 = await personalCoupon(o.uid, "WELCOME", amt, "Referral reward 🎁");
    if (o.refByUid) await personalCoupon(o.refByUid, "REFER", amt, `${o.customerName} ni invite chesinanduku 🎁`);
    await updateDoc(doc(db, "orders", o.id), { refRewarded: true, refCoupon: c1, updatedAt: serverTimestamp() });
    toast(`Rewards ichamu (${rupees(amt)} each) — customers cart lo chustharu`);
    loadReferrals();
  } catch (ex) { toast("Avvaledhu: " + (ex.code || ex.message), "bad"); b.disabled = false; }
}

// ---------------- Birthdays ----------------
let bdays = [];
async function loadBirthdays() {
  const el = document.getElementById("bd-list");
  try {
    const snap = await getDocs(query(collection(db, "users"), where("bday", "==", dateKey().slice(5))));
    bdays = snap.docs.map((d) => ({ uid: d.id, ...d.data() }));
  } catch (ex) { bdays = []; console.warn(ex); }
  if (!el) return;
  el.innerHTML = bdays.length ? bdays.map((u) => `
    <div class="list-row">
      <div class="meta"><strong>🎂 ${esc(u.name || "")}</strong><span class="muted" style="margin:0;font-size:13px">${esc(formatPhone(u.phone))}${u.bdayGift === dateKey() ? " · ✓ gift ichamu" : ""}</span></div>
      ${u.bdayGift === dateKey() ? `<a class="btn btn-ghost btn-sm" href="${waTo(u.phone, `Happy Birthday ${u.name || ""}! 🎂 KNGR Foods nunchi mee kosam gift coupon app lo undhi. Enjoy! 🎉`)}" target="_blank" rel="noopener">💬 Wish</a>`
        : `<button class="btn btn-ok btn-sm" type="button" data-bday="${esc(u.uid)}">🎁 Gift coupon</button>`}
    </div>`).join("") : `<p class="muted" style="margin:0">Ivvala evari birthday ledhu.</p>`;
}
async function onBdayClick(e) {
  const b = e.target.closest("[data-bday]");
  if (!b) return;
  const u = bdays.find((x) => x.uid === b.dataset.bday);
  const amt = Math.round(Number(document.getElementById("bd-amt").value || 50));
  b.disabled = true;
  try {
    const code = await personalCoupon(u.uid, "BDAY", amt, "Happy Birthday 🎂", 7);
    await updateDoc(doc(db, "users", u.uid), { bdayGift: dateKey() });
    toast(`${code} ${u.name} ki ichamu 🎉`);
    loadBirthdays();
  } catch (ex) { toast("Avvaledhu: " + (ex.code || ex.message), "bad"); b.disabled = false; }
}

// ---------------- Customer search / block ----------------
let found = [];
async function searchCustomer() {
  const d = document.getElementById("cs-ph").value.trim();
  const out = document.getElementById("cs-out");
  if (!isValidIndianMobile(d)) return toast("10-digit number ivvandi", "bad");
  out.innerHTML = `<div class="skeleton" style="height:60px"></div>`;
  try {
    const snap = await getDocs(query(collection(db, "users"), where("phone", "==", "+91" + d)));
    found = snap.docs.map((x) => ({ uid: x.id, ...x.data() }));
    const os = await getDocs(query(collection(db, "orders"), where("phone", "==", "+91" + d)));
    const orders = os.docs.map((x) => x.data());
    const cnt = (s) => orders.filter((o) => o.status === s).length;
    const noShow = orders.filter((o) => o.status === "cancelled" && /phone|address/i.test(o.cancelReason || "")).length;
    out.innerHTML = found.length ? found.map((u) => `
      <div class="cmp-admin ${u.blocked ? "" : "ok"}">
        <b>${esc(u.name || "—")}</b> ${u.blocked ? '<span class="badge badge-off">BLOCKED</span>' : ""}
        <div class="muted" style="margin:0;font-size:13px">${esc(formatPhone(u.phone))}${u.email ? " · " + esc(u.email) : ""}${u.dob ? " · 🎂 " + esc(u.dob) : ""}</div>
        <div style="font-size:13px;margin:6px 0">Orders: ${orders.length} · Delivered ${cnt("delivered")} · Cancelled ${cnt("cancelled")} · Rejected ${cnt("rejected")}${noShow ? ` · <b class="err">No-show ${noShow}</b>` : ""}</div>
        <button class="btn ${u.blocked ? "btn-ok" : "btn-danger"} btn-sm" type="button" data-block="${esc(u.uid)}">${u.blocked ? "Unblock" : "🚫 Block (orders aapu)"}</button>
      </div>`).join("") : `<p class="muted" style="margin:0">Ee number tho customer ledhu.</p>`;
  } catch (ex) { out.innerHTML = `<p class="err">Load avvaledhu: ${esc(ex.code || ex.message)}</p>`; }
}
async function onCustomerClick(e) {
  const b = e.target.closest("[data-block]");
  if (!b) return;
  const u = found.find((x) => x.uid === b.dataset.block);
  if (!u) return;
  if (!u.blocked && !window.confirm(`${u.name} ni block cheyala? Vaallu order pettaleru.`)) return;
  try {
    await updateDoc(doc(db, "users", u.uid), { blocked: !u.blocked, blockedBy: me.name || me.email, blockedAt: serverTimestamp() });
    toast(u.blocked ? "Unblocked ✓" : "Blocked 🚫");
    searchCustomer();
  } catch (ex) { toast("Avvaledhu: " + (ex.code || ex.message), "bad"); }
}

// ---------------- Reviews ----------------
async function loadReviews() {
  const el = document.getElementById("rv-admin");
  try {
    const snap = await getDocs(collection(db, "reviews"));
    const list = snap.docs.map((d) => d.data()).sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0)).slice(0, 25);
    if (!el) return;
    el.innerHTML = list.length ? list.map((r) => `
      <div class="rv ${Number(r.stars) <= 2 ? "bad" : ""}">
        <span class="rv-st">${"★".repeat(Number(r.stars))}<span class="rv-off">${"★".repeat(5 - Number(r.stars))}</span></span>
        <b> ${esc(r.restaurantName)}</b> · #${esc(r.orderNo)} · ${esc(r.name || "")}
        ${r.text ? `<p style="margin:2px 0 0">"${esc(r.text)}"</p>` : ""}
        ${r.riderName ? `<small class="muted">Rider ${esc(r.riderName)}: ${r.riderGood === true ? "👍" : r.riderGood === false ? "👎" : "—"}</small>` : ""}
      </div>`).join("") : `<p class="muted" style="margin:0">Inka reviews levu.</p>`;
  } catch (ex) { if (el) el.innerHTML = `<p class="err">${esc(ex.code || ex.message)}</p>`; }
}
