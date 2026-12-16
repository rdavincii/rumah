# Rumah

A household app for tracking **pantry and groceries, toiletries, skincare and bath items, cleaning supplies, chores and spending**. It keeps a record of what you use and buy, then predicts when each item will run out and when to buy it again.

- **Quick buttons**: *Used*, *Finished*, *Bought*. Every tap can be undone.
- **Predictions**: works out how fast you use each item from your history, or from your own "1 unit lasts about N days" estimate until there is enough history. From that it shows days left, run-out date and buy-by date.
- **Shopping list**: anything running low is added automatically, grouped by store with an estimated cost. Ticking an item records the purchase and its price.
- **Chores**: repeat every N days, track who did it, optionally take turns, and keep a history.
- **Spending**: monthly totals in RM, breakdown by category or store, top items, waste from items thrown away, and saved receipts.
- **Scanning**: scan a barcode (filled in from Open Food / Beauty / Products Facts) or a receipt photo (read by Gemini through your Apps Script).
- **Shared**: your household shares one Google Sheet, using a passcode.
- **Works offline**: changes are queued and synced when you're back online.
- **Light and dark mode**, and it can be installed as an app (PWA).

## 1. Run it

```powershell
npm install
npm run dev          # http://localhost:5180 on this PC
npm run dev:lan      # https://<your-PC-IP>:5180 for phones on the same Wi-Fi
```

On first launch choose **Just this device** to try it with sample data, or **Connect Google Sheet** (see section 2).

> [!IMPORTANT]
> **Don't run `npm install` inside the Google Drive folder.** Drive locks files while it syncs, so npm fails with `EPERM`. Keep the source in Drive, and install and run from a local copy:
> ```powershell
> robocopy "<this folder>" C:\dev\rumah /MIR /XD node_modules node_modules_stale node_modules_stale2 dist dev-dist
> cd C:\dev\rumah; npm install; npm run dev
> ```
> Re-run the `robocopy` line after editing files in Drive. Alternatively, move the project out of Drive and use git.

### Using it on your phone (same Wi-Fi)

1. Run `npm run dev:lan`. Vite prints a `Network: https://192.168.x.x:5180/` address.
2. Open that address on your phone. The browser warns about the certificate because it is self-signed. Choose **Advanced, then Proceed**. This is a one-time step per device.
3. HTTPS is needed so the barcode scanner can use the camera.
4. If Windows Firewall asks, allow Node.js on **Private networks**.

> [!NOTE]
> With a self-signed certificate, Android Chrome may not offer **Install app** and won't work offline. Everything else works.
> For a proper installable app, deploy it later to free static hosting (for example, Netlify, Vercel, Cloudflare Pages or GitHub Pages). Run `npm run build` and upload the `dist/` folder. The app uses hash routing, so no server config is needed.

## 2. Google Sheet + Apps Script (shared household data)

1. Create a new Google Sheet, for example **"Rumah"**.
2. In the Sheet, open **Extensions, then Apps Script**. Delete the sample code and paste in everything from [`apps-script/Code.gs`](apps-script/Code.gs). Save.
3. Open **Project Settings (gear icon), then Script Properties**, and add:
   | Property | Value |
   |---|---|
   | `PASSCODE` | a household passcode you choose (required) |
   | `GEMINI_API_KEY` | your key from <https://aistudio.google.com/apikey> (optional, only for receipt scanning) |
   | `GEMINI_MODEL` | optional, defaults to `gemini-2.5-flash` |
4. In the editor, select the function **`setup`** and click **Run**. Approve the permissions. This creates the tabs: Members, Locations, Items, Events, Purchases, Receipts, ShoppingList, Chores, ChoreLog.
5. Optional: run **`selfTest`** to check that writes work.
6. Click **Deploy, then New deployment, then the type gear, then Web app**:
   - *Execute as*: **Me**
   - *Who has access*: **Anyone**. The passcode is what protects the data.
   - Click **Deploy** and copy the **Web app URL** (it ends in `/exec`).
7. In Rumah, choose **Connect Google Sheet**, paste the URL and enter the passcode.
   - **First device**: the Sheet is empty, so you enter household names (and can add sample data).
   - **Other household members**: open the same app address, connect with the same URL and passcode, and pick their name.

If you change `Code.gs` later, go to **Deploy, then Manage deployments, then Edit**, choose **Version: New version**, then **Deploy**. The URL stays the same.

> [!TIP]
> You can edit the Sheet directly, for example to bulk-edit prices. Leave the `id` column alone. The app picks up changes on its next sync (within a minute, or when you switch back to the app).

## 3. How predictions work

- Each item has an event log: *bought*, *used*, *finished*, *stock count* and *thrown away*.
- **Usage rate** = units consumed in the last 180 days ÷ days since the first logged event. A lower stock count also counts as usage. Thrown-away stock counts as waste, not usage.
- When there is less than 3 weeks of history, the rate is blended with your manual "1 unit lasts about N days" estimate.
- **Days left** = stock ÷ rate. **Buy by** = run-out date − warning days. The default is 2 days, set in Settings; each item can override it.
- Status:
  - **Out**: no stock left.
  - **Low**: at or below the "Low at" amount, or within the warning days.
  - **Buy soon**: within the warning days + 7.
- *Out* and *Low* items appear on the shopping list automatically. You can hide one for 3 or 7 days.

## 4. Development

```powershell
npm run typecheck
npm test
npm run build
npm run icons        # regenerate PWA icons (public/*.png)
```

Project layout:

- `src/lib`: pure logic (predictions, chores, actions, ops, store/sync, API client, seed data), covered by `tests/`.
- `src/pages`, `src/components`: React UI (Tailwind 4, recharts, lucide icons).
- `apps-script/Code.gs`: Sheet backend (`ping`, `pull`, `push`, `parseReceipt`).

Data on each device is stored in IndexedDB. Sync works like this:

- Every change is an *op* (`upsert`, `delete`, or `inc` for quantities, so two people tapping *Used* at once don't overwrite each other).
- Ops are applied immediately on the device and queued.
- The queue is pushed to Apps Script, which applies the ops under a lock and returns the latest tables.
