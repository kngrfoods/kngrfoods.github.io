// KNGR Foods — Admin: App settings (Part 1 + R3)
// Orders ON/OFF, min order, free delivery, COD switch + limit, packing, GST,
// delivery time slots (Lunch / Dinner), support phone.
// Firestore lo "settings/app" document lo save avuthundhi. Customer app idhe chaduvuthundhi.

import { db } from "./firebase.js";
import { doc, getDoc, getDocs, setDoc, collection, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { esc, toast, isValidIndianMobile, DEFAULT_SLOTS, SLOT_KEYS, minutesOf, DEFAULT_TRIPS, DEFAULT_AREAS, to12h } from "./ui.js";
import { OWNERS } from "./firebase.js";

export const DEFAULT_SETTINGS = {
  acceptingOrders: true,
  deliveryCharge: 20,     // area select cheyakapothe (backup)
  minOrder: 100,
  freeDeliveryAbove: 0,   // 0 = free delivery offer ledhu
  codEnabled: true,
  codLimit: 500,
  packingCharge: 0,
  taxPercent: 0,
  slotsEnabled: true,
  advanceOrders: true,    // tomorrow / mundhuga order
  slots: DEFAULT_SLOTS,
  trips: DEFAULT_TRIPS,
  supportPhone: "",
  referReward: 30,
  whatsappPhone: "",
  supportEmail: "kngrfoods@gmail.com",
  businessAddress: "Kashinagar, Odisha, India",
  closedMessage: "Ippudu orders teesukovatledhu. Konchem sepu tarvatha try cheyandi."
};

// Firestore data + defaults (slots lopala kuda)
export function mergeSettings(data) {
  const s = { ...DEFAULT_SETTINGS, ...(data || {}) };
  const slots = {};
  SLOT_KEYS.forEach((k) => { slots[k] = { ...DEFAULT_SLOTS[k], ...((data && data.slots && data.slots[k]) || {}) }; });
  s.slots = slots;
  const trips = {};
  SLOT_KEYS.forEach((k) => { trips[k] = (data && data.trips && Array.isArray(data.trips[k]) && data.trips[k].length) ? data.trips[k] : DEFAULT_TRIPS[k]; });
  s.trips = trips;
  return s;
}

export async function renderSettings(view) {
  view.innerHTML = `<div class="card"><div class="skeleton" style="height:220px"></div></div>`;
  let s = mergeSettings();
  let areas = DEFAULT_AREAS;
  let riders = { areas: {} };
  let people = Object.entries(OWNERS).map(([email, name]) => ({ email, name, phone: "" }));
  try {
    const [snap, home, rc, st] = await Promise.all([
      getDoc(doc(db, "settings", "app")),
      getDoc(doc(db, "settings", "home")),
      getDoc(doc(db, "config", "riders")).catch(() => null),
      getDocs(collection(db, "staff")).catch(() => null)
    ]);
    if (snap.exists()) s = mergeSettings(snap.data());
    if (home.exists() && Array.isArray(home.data().areas) && home.data().areas.length) areas = home.data().areas;
    if (rc && rc.exists()) riders = { areas: {}, ...rc.data() };
    if (st) st.docs.forEach((d) => {
      const x = d.data();
      if (x.active === false || !["delivery", "team", "admin", "owner"].includes(x.role)) return;
      const ex = people.find((p) => p.email === d.id);
      if (ex) { ex.phone = x.phone || ""; ex.name = x.name || ex.name; } else people.push({ email: d.id, name: x.name || d.id, phone: x.phone || "" });
    });
  } catch (ex) {
    toast("Settings load avvaledhu: " + (ex.code || ex.message), "bad");
  }

  const num = (id, label, v, min, max) => `
    <div class="stack"><label class="label" for="${id}">${label}</label>
      <input id="${id}" class="input" type="number" inputmode="numeric" min="${min}" max="${max}" value="${Number(v)}"></div>`;

  const slotBox = (k) => {
    const sl = s.slots[k];
    return `
    <fieldset class="slot-box">
      <legend><label class="check" style="margin:0"><input id="sl-${k}-on" type="checkbox" ${sl.on ? "checked" : ""}> <b>${esc(sl.label)}</b> slot ON</label></legend>
      <label class="label" for="sl-${k}-label">Peru</label>
      <input id="sl-${k}-label" class="input" maxlength="20" value="${esc(sl.label)}">
      <div class="row-2">
        <div class="stack"><label class="label" for="sl-${k}-of">Orders start</label><input id="sl-${k}-of" class="input" type="time" value="${esc(sl.orderFrom)}"></div>
        <div class="stack"><label class="label" for="sl-${k}-ot">Last order</label><input id="sl-${k}-ot" class="input" type="time" value="${esc(sl.orderTo)}"></div>
      </div>
      <div class="row-2">
        <div class="stack"><label class="label" for="sl-${k}-df">Delivery from</label><input id="sl-${k}-df" class="input" type="time" value="${esc(sl.delFrom)}"></div>
        <div class="stack"><label class="label" for="sl-${k}-dt">Delivery to</label><input id="sl-${k}-dt" class="input" type="time" value="${esc(sl.delTo)}"></div>
      </div>
      ${num(`sl-${k}-max`, "Max orders (0 = limit ledhu)", sl.max, 0, 500)}
    </fieldset>`;
  };

  view.innerHTML = `
  <form id="s-form" class="grid rise" style="align-items:start" novalidate>
    <div class="card stack">
      <h2 class="h3">Orders &amp; bill</h2>
      <label class="check"><input id="s-accept" type="checkbox" ${s.acceptingOrders ? "checked" : ""}> Orders teesukuntunnam (app ON)</label>
      <label class="label" for="s-closed">App OFF unnappudu customers ki message</label>
      <input id="s-closed" class="input" maxlength="120" value="${esc(s.closedMessage)}">
      <div class="row-2">
        ${num("s-min", "Minimum order (₹)", s.minOrder, 0, 2000)}
        ${num("s-free", "Free delivery above (₹, 0 = ledhu)", s.freeDeliveryAbove, 0, 5000)}
      </div>
      <div class="row-2">
        ${num("s-pack", "Packing charge per order (₹)", s.packingCharge, 0, 100)}
        ${num("s-tax", "GST / tax % (0 = ledhu)", s.taxPercent, 0, 28)}
      </div>
      ${num("s-dc", "Backup delivery charge (₹) — area dorakakapothe", s.deliveryCharge, 0, 200)}
      <p class="muted" style="margin:0">Area-wise delivery charges: <b>Home &amp; App</b> tab lo.</p>

      <h2 class="h3" style="margin-top:8px">Payment</h2>
      <label class="check"><input id="s-coden" type="checkbox" ${s.codEnabled ? "checked" : ""}> Cash on delivery (COD) ON</label>
      ${num("s-cod", "COD limit (₹) — inthakante ekkuva bill ki COD raadhu (0 = limit ledhu)", s.codLimit, 0, 10000)}
      <p class="muted" style="margin:0">Online payment (Cashfree) R8 lo vasthundhi. Appati varaku COD OFF chesthe orders raavu.</p>

      <label class="label" for="s-phone">Customer support phone</label>
      <div class="phone-row"><span class="phone-cc">+91</span>
        <input id="s-phone" class="input" type="tel" inputmode="numeric" maxlength="10" value="${esc((s.supportPhone || "").replace(/^\+91/, ""))}" placeholder="10-digit number"></div>
      <label class="label" for="s-wa">WhatsApp number (khaali = paina number)</label>
      <div class="phone-row"><span class="phone-cc">+91</span>
        <input id="s-wa" class="input" type="tel" inputmode="numeric" maxlength="10" value="${esc((s.whatsappPhone || "").replace(/^\+91/, ""))}" placeholder="10-digit number"></div>
      ${num("s-ref", "Refer & earn reward (₹, iddariki)", s.referReward, 0, 200)}
      <label class="label" for="s-mail">Support email</label>
      <input id="s-mail" class="input" type="email" maxlength="60" value="${esc(s.supportEmail || "")}">
      <label class="label" for="s-addr">Business address (Contact Us page lo, PIN code tho)</label>
      <input id="s-addr" class="input" maxlength="140" value="${esc(s.businessAddress || "")}">
    </div>

    <div class="card stack">
      <h2 class="h3">Delivery time slots</h2>
      <label class="check"><input id="s-slots" type="checkbox" ${s.slotsEnabled ? "checked" : ""}> Time slots ON (OFF chesthe restaurant open unnappudu ventane delivery)</label>
      <label class="check"><input id="s-adv" type="checkbox" ${s.advanceOrders ? "checked" : ""}> Advance orders (tomorrow ki, leka slot start kakamundhe)</label>
      ${SLOT_KEYS.map(slotBox).join("")}
      <p class="muted" style="margin:0">Prathi restaurant ki slot OFF / custom last order time: <b>Restaurants &amp; Menu → Edit</b> lo.</p>

      <h2 class="h3" style="margin-top:8px">🛵 Rider trips</h2>
      <p class="muted" style="margin:0;font-size:13px">"Orders varaku" time lopu vachina orders aa trip lo. "Bayaluderu" = rider Kashinagar nunchi start ayye time. Customer ki delivery time deeni batti lekka.</p>
      ${SLOT_KEYS.map((k) => `
        <fieldset class="slot-box">
          <legend><b>${esc(s.slots[k].label)}</b> trips</legend>
          ${[0, 1, 2].map((i) => {
            const t = s.trips[k][i] || { cut: "", dep: "" };
            return `<div class="row-2">
              <div class="stack"><label class="label" for="tr-${k}-${i}-c">Trip ${i + 1}: orders varaku</label><input id="tr-${k}-${i}-c" class="input" type="time" value="${esc(t.cut)}"></div>
              <div class="stack"><label class="label" for="tr-${k}-${i}-d">Trip ${i + 1}: bayaluderu</label><input id="tr-${k}-${i}-d" class="input" type="time" value="${esc(t.dep)}"></div>
            </div>`;
          }).join("")}
          <p class="muted" style="margin:0;font-size:12px">Trip 3 avasaram lekapothe khaali ga vadileyandi.</p>
        </fieldset>`).join("")}

      <h2 class="h3" style="margin-top:8px">📍 Area → Rider (auto-assign)</h2>
      <p class="muted" style="margin:0;font-size:13px">Order vachina ventane aa area rider ki automatic ga vellipothundhi. Rider offline unte vere online rider ki.</p>
      <div class="ar-grid">
        ${areas.map((a, i) => `
          <label class="label" for="ar-${i}">${esc(a.name)}${a.km ? ` <span class="muted">(${esc(a.km)} km)</span>` : ""}</label>
          <select id="ar-${i}" class="input" data-area="${esc(a.name)}">
            <option value="">— Evaru (manual) —</option>
            ${people.map((p) => `<option value="${esc(p.email)}" ${riders.areas[a.name] === p.email ? "selected" : ""}>${esc(p.name)}</option>`).join("")}
          </select>`).join("")}
      </div>
      <button id="s-save" class="btn btn-primary btn-block" type="submit">Save settings</button>
      <p id="s-err" class="err" role="alert"></p>
    </div>
  </form>`;

  const $ = (id) => document.getElementById(id);
  const n = (id) => Math.round(Number($(id).value || 0));
  $("s-phone").addEventListener("input", (e) => { e.target.value = e.target.value.replace(/\D/g, "").slice(0, 10); });
  $("s-wa").addEventListener("input", (e) => { e.target.value = e.target.value.replace(/\D/g, "").slice(0, 10); });
  $("s-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const err = (m) => { $("s-err").textContent = m || ""; };
    err("");
    const phone = $("s-phone").value.trim();
    const slots = {};
    for (const k of SLOT_KEYS) {
      const sl = {
        on: $(`sl-${k}-on`).checked,
        label: $(`sl-${k}-label`).value.trim() || DEFAULT_SLOTS[k].label,
        orderFrom: $(`sl-${k}-of`).value,
        orderTo: $(`sl-${k}-ot`).value,
        delFrom: $(`sl-${k}-df`).value,
        delTo: $(`sl-${k}-dt`).value,
        max: n(`sl-${k}-max`)
      };
      if (!sl.orderFrom || !sl.orderTo || !sl.delFrom || !sl.delTo) return err(`${sl.label}: anni timings ivvandi.`);
      if (minutesOf(sl.orderFrom) >= minutesOf(sl.orderTo)) return err(`${sl.label}: "Orders start" kanna "Last order" tarvatha undali.`);
      if (minutesOf(sl.delFrom) >= minutesOf(sl.delTo)) return err(`${sl.label}: "Delivery from" kanna "Delivery to" tarvatha undali.`);
      slots[k] = sl;
    }
    const data = {
      acceptingOrders: $("s-accept").checked,
      closedMessage: $("s-closed").value.trim() || DEFAULT_SETTINGS.closedMessage,
      deliveryCharge: n("s-dc"),
      minOrder: n("s-min"),
      freeDeliveryAbove: n("s-free"),
      packingCharge: n("s-pack"),
      taxPercent: n("s-tax"),
      codEnabled: $("s-coden").checked,
      codLimit: n("s-cod"),
      slotsEnabled: $("s-slots").checked,
      advanceOrders: $("s-adv").checked,
      slots,
      supportPhone: phone ? "+91" + phone : "",
      whatsappPhone: $("s-wa").value.trim() ? "+91" + $("s-wa").value.trim() : "",
      supportEmail: $("s-mail").value.trim(),
      referReward: n("s-ref"),
      businessAddress: $("s-addr").value.trim() || DEFAULT_SETTINGS.businessAddress
    };
    const trips = {};
    for (const k of SLOT_KEYS) {
      const list = [];
      for (const i of [0, 1, 2]) {
        const c = $(`tr-${k}-${i}-c`).value, d = $(`tr-${k}-${i}-d`).value;
        if (!c && !d) continue;
        if (!c || !d) return err(`${slots[k].label} Trip ${i + 1}: rendu times ivvandi.`);
        if (minutesOf(d) < minutesOf(c)) return err(`${slots[k].label} Trip ${i + 1}: bayaluderu time "orders varaku" tarvatha undali.`);
        if (list.length && minutesOf(c) <= minutesOf(list[list.length - 1].cut)) return err(`${slots[k].label}: trips time order lo undali.`);
        list.push({ cut: c, dep: d });
      }
      if (!list.length) return err(`${slots[k].label}: kanisam okka trip undali.`);
      trips[k] = list;
    }
    data.trips = trips;
    const map = {};
    view.querySelectorAll("[data-area]").forEach((sel) => { if (sel.value) map[sel.dataset.area] = sel.value; });
    const ppl = {};
    people.forEach((p) => { if (Object.values(map).includes(p.email)) ppl[p.email.replace(/\./g, ",")] = { name: p.name, phone: p.phone || "" }; });
    if (data.deliveryCharge < 0 || data.deliveryCharge > 200) return err("Delivery charge ₹0–₹200 madhya undali.");
    if (data.taxPercent < 0 || data.taxPercent > 28) return err("Tax 0–28% madhya undali.");
    if (phone && !isValidIndianMobile(phone)) return err("Support phone 10 digits undali.");
    if ($("s-wa").value.trim() && !isValidIndianMobile($("s-wa").value.trim())) return err("WhatsApp number 10 digits undali.");
    const btn = $("s-save");
    btn.disabled = true;
    try {
      await setDoc(doc(db, "settings", "app"), { ...data, updatedAt: serverTimestamp() }, { merge: true });
      await setDoc(doc(db, "config", "riders"), { areas: map, people: ppl, updatedAt: serverTimestamp() });
      toast("Settings saved ✓");
    } catch (ex) {
      console.error(ex);
      err("Save avvaledhu: " + (ex.code || ex.message));
    } finally {
      btn.disabled = false;
    }
  });
}
