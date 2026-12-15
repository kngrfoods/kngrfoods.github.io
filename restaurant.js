// KNGR Foods — Restaurant panel (Part 0: login + shell)
// Part 4 lo: new order sound alert, Accept/Reject, prep time, Food ready, item on/off, settlements.

import { startApp } from "./auth.js";
import { esc, topbarHTML } from "./ui.js";

const root = document.getElementById("app");

startApp({
  root,
  allowed: ["restaurant", "owner", "admin"],
  panel: "restaurant",
  title: "Restaurant login",
  subtitle: "KNGR Foods partner restaurants kosam. Registered number tho login avvandi.",
  onReady: (me) => {
    root.innerHTML = `
    ${topbarHTML({ panel: "Restaurant", name: me.name, role: me.role })}
    <main class="wrap stack">
      <section class="card card-dark rise">
        <h1 class="h1" style="margin:0 0 4px">Namaskaram ${esc(me.name || "")} 🙏</h1>
        <p class="muted" style="margin:0">KNGR Foods tho kalisi pani chesthunnanduku thanks.</p>
      </section>
      <div class="grid">
        <div class="card rise d1"><p class="muted">Ivvala orders</p><div class="stat">—</div></div>
        <div class="card rise d2"><p class="muted">Ee vaaram settlement</p><div class="stat">₹—</div></div>
      </div>
      <section class="soon rise d3">
        <div class="h3">New orders</div>
        <p class="muted" style="margin:6px 0 0">Part 4 lo: kotha order vachinappudu sound alert, Accept / Reject, prep time, "Food ready" button.</p>
      </section>
    </main>`;
  }
});
