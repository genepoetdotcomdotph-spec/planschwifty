# PlanBill — Plan Takeoff & Weekly Progress Billing

PlanSwift-style takeoff on a PDF layout plan (linear / area / volume / count), linked to BOM pay items and billed week by week.

## Live app
GitHub Pages serves `index.html`. Data is saved by a Google Apps Script backend (`Code.gs`) into a Google Sheet + Drive folder that it creates by itself.

## Setup (once)
1. **Apps Script** — script.google.com → New project → paste `Code.gs`.
   Deploy → New deployment → Web app → Execute as **Me**, Who has access **Anyone** → Deploy → copy the `/exec` URL.
2. **GitHub** — upload `index.html` to this repo (root). Settings → Pages → Source: branch `main`, folder `/(root)` → Save.
3. **Connect** — open the Pages URL, press **Connect** in the top bar, paste the `/exec` URL. Done (remembered in that browser).

Optional: paste the URL into `DEFAULT_API_URL` inside `index.html` so nobody has to press Connect.

## How to use
1. Upload PDF → 2. SCALE: click two ends of a known dimension, type its length (m) → 3. Trace with LINEAR / AREA / VOLUME / COUNT → 4. Save each shape with its BOM code + unit price → 5. Progress tab: enter quantity done this week after site inspection → 6. Billing tab: this week's bill, billed to date, CSV / print.

Keys: Enter or double-click = finish · Esc = cancel · Backspace = undo last point.

## Install as an app (PWA)
Upload `manifest.json`, `sw.js`, `icon-192.png`, `icon-512.png`, `icon-maskable-512.png` next to `index.html`.
- Chrome / Edge (desktop or Android): open the Pages link → **Install app** button in the top bar (or the ⊕ icon in the address bar).
- iPhone / iPad: Safari → Share → **Add to Home Screen**.
The app opens full-screen with its own icon; the screen loads offline, data still needs internet.
