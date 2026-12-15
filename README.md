# KNGR Foods 🍛

Kashinagar local restaurants nunchi food delivery app.

| Panel | Link |
|---|---|
| Customer app | https://kngrfoods.github.io |
| Admin panel | https://kngrfoods.github.io/admin/ |
| Team & Delivery | https://kngrfoods.github.io/team/ |
| Restaurant panel | https://kngrfoods.github.io/restaurant/ |

---

## Part 0 — Upload & Setup (step by step)

### 1. Files upload
1. Zip extract cheyandi (right click → **Extract All**).
2. GitHub lo `kngrfoods/kngrfoods.github.io` repo open → **Add file → Upload files**.
3. Extract chesina folder **lopala unna** anni files & folders (`index.html`, `admin`, `team`, `restaurant`, `js`, `css`, `assets`, `manifest.json`, `firestore.rules`, `README.md`) select chesi drag & drop cheyandi.
   - Folder ni kaadhu, **folder lopala unnavi** drag cheyali.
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
| Owner (Naveen) | `/admin/` → 7735436363 tho login | Admin panel open |
| Team add | Admin → **Team** tab → Sidhartha, Mani add (role: Team) | List lo vente kanipisthundhi |
| Team login | `/team/` → Sidhartha number tho login | Team panel open |
| Access block | Customer number tho `/admin/` open | "Access ledhu" screen |

---

## Files (evi emi chesthayi)

| File | Pani |
|---|---|
| `index.html` + `js/customer.js` | Customer app |
| `admin/` + `js/admin.js` | Admin panel |
| `team/` + `js/team.js` | Team & Delivery panel |
| `restaurant/` + `js/restaurant.js` | Restaurant panel |
| `js/firebase.js` | Firebase connection + Owner number |
| `js/auth.js` | Phone OTP login + role check |
| `js/ui.js` | Common helpers (toast, topbar) |
| `css/style.css` | Design (colours, buttons, animations) |
| `firestore.rules` | Database security (Firebase console lo paste cheyali) |

## Roles
- **Owner**: `js/firebase.js` + `firestore.rules` lo fixed number. Full control.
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
