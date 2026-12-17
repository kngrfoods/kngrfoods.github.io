# KNGR Foods 🍛

Kashinagar local restaurants nunchi food delivery app.

| Panel | Link |
|---|---|
| Customer app | https://kngrfoods.github.io |
| Admin panel | https://kngrfoods.github.io/admin.html |
| Team & Delivery | https://kngrfoods.github.io/team.html |
| Restaurant panel | https://kngrfoods.github.io/restaurant.html |

---

## Part 0 — Upload & Setup (step by step)

### 1. Files upload
1. Zip extract cheyandi (right click → **Extract All**).
2. GitHub lo `kngrfoods/kngrfoods.github.io` repo open → **Add file → Upload files**.
3. **choose your files** click → extract chesina folder lo unna **16 files** anni select (Ctrl + A) → Open. Folders levu, anni files okke chota.
4. Kinda **Commit changes** click.

### 2. GitHub Pages on
1. Repo → **Settings → Pages**.
2. **Source: Deploy from a branch** → Branch: **main** → Folder: **/ (root)** → **Save**.
3. 1–2 nimishallo `https://kngrfoods.github.io` live avuthundhi.

### 3. Firestore rules
1. Firebase console → **Firestore Database → Rules** tab.
2. Unna text antha delete chesi, `firestore.rules` file lo unna text motham paste cheyandi.
3. **Publish** click.

### 4. Test
| Test | Ela | Result ravali |
|---|---|---|
| Customer login | `kngrfoods.github.io` → test number + OTP `123456` | Peru adugutundhi → Home lo 3 green ✓ |
| Owner (Naveen) | `admin.html` → 7735436363 tho login | Admin panel open |
| Team add | Admin → **Team** tab → Sidhartha, Mani add (role: Team) | List lo vente kanipisthundhi |
| Team login | `team.html` → Sidhartha number tho login | Team panel open |
| Access block | Customer number tho `admin.html` open | "Access ledhu" screen |

---

## Part 1 — Restaurants, Menu, Settings

1. `admin.js`, `admin-restaurants.js`, `admin-settings.js`, `ui.js`, `style.css`, `firestore.rules`, `README.md` upload → Commit.
2. Kotha `firestore.rules` text ni Firebase → Firestore → Rules lo paste → **Publish** (idhi cheyakapothe save avvadhu).
3. `admin.html` → **Restaurants & Menu** tab → restaurant add → **Menu** → items add.
4. **Settings** tab → delivery charge, minimum order, COD limit → Save.

## Part 2 — Customer app (order cheyadam)

1. `customer.js`, `admin.js`, `admin-restaurants.js`, `admin-settings.js`, `ui.js`, `style.css`, `firestore.rules`, `README.md` upload → Commit.
2. Kotha `firestore.rules` ni Firebase → Firestore → Rules lo paste → **Publish**.
3. Test: `kngrfoods.github.io` → restaurant → ADD → View cart → address → Place order → Order status page.
4. Admin panel **Dashboard** lo aa order live ga kanipisthundhi.

| Customer screen | Link |
|---|---|
| Home | `kngrfoods.github.io` |
| Cart | `kngrfoods.github.io/#/cart` |
| My orders | `kngrfoods.github.io/#/orders` |
| Profile | `kngrfoods.github.io/#/profile` |

## Part 3 — Team & Delivery panel

1. Ee zip lo **anni files** unnayi → anni upload → Commit (patha files replace avuthayi).
2. Kotha `firestore.rules` ni Firebase → Firestore → Rules lo paste → **Publish**.
3. Team: `kngrfoods.github.io/team.html` → **Sound ON** button nokkandi (kotha order vasthe sound).
4. Order flow: New → (restaurant ki call) **✓ 15 min** → **Cooking** → **Food ready** → delivery person select → **Picked up** → **Delivered · cash collected**.
5. Delivery boy: Admin → Team tab lo role **Delivery** tho add → vaallu `team.html` lo login → thanaki assign chesina orders maatrame kanipisthayi.

## Update — Okke link login (customer password + staff OTP)

1. Ee zip lo anni files upload → Commit.
2. Firebase → Authentication → Sign-in method → **Add new provider → Email/Password → Enable** (first toggle maatrame) → Save.
3. Kotha `firestore.rules` paste → **Publish**.
4. `kngrfoods.github.io` → **New account** (peru, mobile, password, confirm) → home.
5. Staff: same page kinda **Admin / Team / Restaurant** → OTP → vaalla panel ki automatic ga velthundhi.

## R1 — Staff security (Gmail login + device approval + 8-digit PIN)

1. Firebase → Authentication → Sign-in method → **Add new provider → Google → Enable** → support email `kngrfoods@gmail.com` → Save.
2. Ee zip lo anni files upload → Commit (kotha file: `security.js`).
3. Kotha `firestore.rules` paste → **Publish**.
4. `kngrfoods.github.io` → kinda **Admin** → **Continue with Google** (Owner Gmail) → 8-digit PIN set.
5. Admin → **Team** tab → Mani, Sidhartha, Sai Kumar ni vaalla Gmail tho add.
6. Vaallu login ayyaka Team tab lo **Approve device** → vaallu PIN set chestharu.
7. Patha "+91…" members list lo unte **Remove** cheyandi (avi OTP time vi).

## R2 — Yellow theme + Home + Menu tags

1. Ee zip lo anni files upload → Commit (kotha: `admin-home.js`, `logo.png`, `icon-192.png`, `icon-512.png`).
2. Rules marpu ledhu (R1 rules ne).
3. Admin → **Home & App**: banners, categories order, delivery areas & charges → Save.
4. Admin → **Restaurants & Menu**: tagline, prep time, ⭐ Featured, 🔥 Popular; items lo ★ Bestseller, 🔥 Today's Special.

## Files (evi emi chesthayi)

| File | Pani |
|---|---|
| `index.html` + `customer.js` | Customer app (home, menu, cart, order, tracking, profile) |
| `admin.html` + `admin.js` | Admin panel (tabs, dashboard, team) |
| `admin-restaurants.js` | Admin: restaurants & menu |
| `admin-home.js` | Admin: banners, categories order, delivery areas |
| `admin-settings.js` | Admin: delivery charge, COD limit, app ON/OFF |
| `team.html` + `team.js` | Team & Delivery panel (live orders, sound alert, status, delivery, COD cash) |
| `restaurant.html` + `restaurant.js` | Restaurant panel |
| `firebase.js` | Firebase connection + Owner number |
| `auth.js` | Customer password login + staff Google login + role check |
| `security.js` | Staff device approval + 8-digit PIN + auto lock |
| `ui.js` | Common helpers (toast, topbar) |
| `style.css` | Design (colours, buttons, animations) |
| `icon.svg`, `manifest.json` | App icon, phone install |
| `firestore.rules` | Database security (Firebase console lo paste cheyali) |

## Roles
- **Owner**: `firebase.js` + `firestore.rules` lo fixed number. Full control.
- **Admin / Team / Delivery / Restaurant**: Admin panel → Team tab nunchi add cheyochu.
- **Customer**: migatha andaru.

## Common errors
| Error | Solution |
|---|---|
| `auth/unauthorized-domain` | Firebase → Authentication → Settings → Authorized domains lo `kngrfoods.github.io` add |
| `auth/billing-not-enabled` | Real SMS ki Blaze plan kavali. Testing ki test numbers (`123456`) vaadandi |
| `permission-denied` / Database ✗ | `firestore.rules` Firebase lo Publish ayyindha check |
| Page lo patha version | `Ctrl + Shift + R` (hard refresh) |
| 404 page | Settings → Pages lo branch `main`, folder `/ (root)` check; 2 nimishalu wait |

## R3 — Cart, coupons, time slots (Dec 2026)
1. Ee zip lo anni files GitHub repo lo upload cheyandi (kotha file: **admin-coupons.js**).
2. **firestore.rules** text motham Firebase → Firestore → Rules lo paste chesi **Publish** cheyandi (coupons, slotCounts, bill checks kosam — idhi cheyakapothe orders fail avuthayi).
3. Admin → **Settings**: Lunch / Dinner slot timings, packing, COD ON/limit check chesi **Save settings** okkasari nokkandi.
4. Admin → **Offers & Coupons** lo coupons create cheyandi.
5. Admin → Restaurants → Edit lo prathi restaurant ki Lunch/Dinner ON/OFF, custom last order time.

## R3.5 — Customer Gmail login, profile, favourites, help (Dec 2026)
1. Zip lo anni files GitHub lo upload (marinavi: auth.js, customer.js, admin-settings.js, style.css, firestore.rules).
2. **firestore.rules** Firebase lo paste chesi **Publish** (Gmail customers orders kosam — idhi lekapothe vaalla orders fail).
3. Admin → Settings: WhatsApp number, support email, business address (PIN code tho) ichi Save.
4. Policies pages (Terms, Privacy, Refund, Delivery, Contact) Cashfree approval ki kavali — okasari chadivi, marpulu unte cheppandi.

## R4 — Restaurant panel, trips, auto-assign, live tracking, delivery OTP (Dec 2026)
1. Zip lo anni files GitHub lo upload (restaurant.js puuthiga kotha version).
2. **firestore.rules** Firebase lo paste chesi **Publish** — restaurant panel, rider location, OTP anni deeni meeda pani chestayi.
3. Admin → **Settings**: Rider trips timings check, **Area → Rider** prathi area ki rider select chesi **Save**.
4. Admin → **Team**: prathi restaurant owner Gmail ni role **Restaurant** + aa restaurant select chesi add. Vaallu `kngrfoods.github.io/restaurant.html` lo Google login → device approve → PIN.
5. Riders `team.html` lo **Online avvu** nokkali. Picked up ayyaka page open ga, screen ON unchali (live location).
6. Delivery appudu customer cheppina 4-digit OTP type chesthe ne Delivered avuthundhi.
7. Firebase "index kavali" ani error lo link vasthe aa link open chesi **Create index** nokkandi (okkasari).

## R5 — Ratings, complaints, refer & earn, birthday, block (Dec 2026)
1. Zip files GitHub lo upload (kotha file: **admin-care.js**).
2. **firestore.rules** Firebase lo paste → **Publish**.
3. Admin → **Customer care** tab: complaints, referral rewards, birthdays, customer block, reviews.
4. Admin → Settings: "Refer & earn reward" amount set chesi Save.

## R6 — Money & Reports (Dec 2026)
1. Zip files GitHub lo upload (kotha file: **admin-reports.js**). R5 zip mundu upload chesi unte ee zip lo anni files undhi, direct ga ee zip upload cheyochu.
2. **firestore.rules** Firebase lo paste → **Publish**.
3. Admin → **💰 Reports**: Ivvala / Ee vaaram / Ee nela leka dates select → sales, KNGR earnings, charts, restaurant settlement (Paid mark), riders COD cash (Cash received), Excel download.
4. Restaurant panel lo **💰 Payouts** tab: KNGR ichina payments chudochu.
5. Restaurant commission % Admin → Restaurants → Edit lo marchochu.
