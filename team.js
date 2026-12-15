// KNGR Foods — Team & Delivery panel (Part 0: login + shell)
// Part 3 lo: live orders board, restaurant call, delivery assign, Picked/Delivered, COD summary.

import { startApp } from "./auth.js";
import { esc, topbarHTML } from "./ui.js";

const root = document.getElementById("app");

startApp({
  root,
  allowed: ["owner", "admin", "team", "delivery"],
  title: "Team login",
  subtitle: "KNGR Foods team & delivery panel. Mee registered number tho login avvandi.",
  onReady: (me) => {
    const isDelivery = me.role === "delivery";
    root.innerHTML = `
    ${topbarHTML({ panel: isDelivery ? "Delivery" : "Team", name: me.name, role: me.role })}
    <main class="wrap stack">
      <section class="card card-dark rise">
        <p class="muted" style="margin:0"><span class="live-dot"></span>&nbsp; Online</p>
        <h1 class="h1" style="margin:6px 0 4px">Hi ${esc(me.name || "")} 👋</h1>
        <p class="muted" style="margin:0">${isDelivery
          ? "Mee assigned deliveries ikkada kanipisthayi."
          : "Ivvalti orders, restaurants, deliveries anni ikkada manage cheyochu."}</p>
      </section>

      <div class="grid">
        <div class="card rise d1"><p class="muted">New orders</p><div class="stat">—</div></div>
        <div class="card rise d2"><p class="muted">On the way</p><div class="stat">—</div></div>
        <div class="card rise d3"><p class="muted">Ivvala COD cash</p><div class="stat">₹—</div></div>
      </div>

      <section class="soon rise d4">
        <div class="h3">${isDelivery ? "Naa deliveries" : "Live orders board"}</div>
        <p class="muted" style="margin:6px 0 0">Part 3 lo: New → Accepted → Cooking → Ready → Picked up → Delivered.
        Orders realtime ga ikkada move avuthayi.</p>
      </section>
    </main>`;
  }
});
