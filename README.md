# Rumah

A household app for tracking **pantry and groceries, toiletries, skincare and bath items, cleaning supplies, chores and spending**, plus each person's **calories, habits, workouts, skincare routine and journal** (merged in from the Daywell and Daymark apps). It keeps a record of what you use and buy, then predicts when each item will run out and when to buy it again.

Five tabs: **Today** (your day at a glance), **Home** (stock, shopping, to-do), **Food** (calories and meals), **Me** (habits, workout, skincare, journal, progress) and **Money** (household and personal spending, budgets). Tap the avatar at the top to switch who is using the app; personal tabs follow that person.

- **Quick buttons**: *Used*, *Finished*, *Bought*. Every tap can be undone.
- **Predictions**: works out how fast you use each item from your history, or from your own "1 unit lasts about N days" estimate until there is enough history. From that it shows days left, run-out date and buy-by date.
- **Shopping list**: anything running low is added automatically, grouped by store with an estimated cost. Ticking an item records the purchase and its price.
- **Chores**: repeat every N days, track who did it, optionally take turns, and keep a history.
- **Money**: household (groceries + shared spends) and personal spending with a Household / Mine / Both switch, budgets for the household or per person, monthly totals in RM, breakdown by category or store, top items, waste, receipts and CSV export.
- **Food**: calorie ring and macros, quick log by typing or voice ("nasi lemak rm5 and teh tarik 2.50" logs the meals and the spend together), barcode and photo scan, weight trend, my foods and recipes. Using food from stock can log it as a meal.
- **Me**: habits with streaks, workouts, skincare routine (ticking it counts your products' usage), check-ins, gratitude and a **private journal**, XP, quests, badges and a garden (each person can switch the rewards off).
- **To-do**: household chores and personal to-dos in one list.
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

> [!NOTE]
> The project lives in `C:\dev\rumah`, outside Google Drive, because Drive's file locking breaks `npm install`. The code is tracked with git, so commit your changes (`git add -A; git commit -m "..."`). For an off-machine backup, push it to a private GitHub repository. Household data isn't affected by any of this: it lives in your Google Sheet, or in the browser in local mode.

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
   | `GEMINI_API_KEY` | your key from <https://aistudio.google.com/apikey> (optional; AI scans of receipts, products and meals. Also unlocks Gemma on the same key as an automatic backup) |
   | `GITHUB_MODELS_TOKEN` | optional free backup: a GitHub fine-grained personal access token with **Models: read** from <https://github.com/settings/personal-access-tokens> (used when Gemini and Gemma are busy) |
   | `GITHUB_MODEL` | optional GitHub Models model id (default `openai/gpt-4.1-mini`, then `openai/gpt-4o-mini`) |
   | `GROQ_API_KEY` | free key from <https://console.groq.com/keys> (recommended: answers text requests such as item nutrition first, in about 1 s; also voice input and a photo backup that reads photos in two steps. Order for text: Groq → Gemini Flash-Lite → OpenRouter free → Gemini Flash; for photos: Flash-Lite → Flash → OpenRouter free → Groq → Gemma. Run **`checkAi`** to time every provider) |
   4. In the editor, select the function **`setup`** and click **Run**. Approve the permissions. This creates all the tabs (household, food, money and personal ones) plus a hidden **Deleted** tab used for fast syncing.
5. Optional: run **`selfTest`** to check that writes work.
6. Click **Deploy, then New deployment, then the type gear, then Web app**:
   - *Execute as*: **Me**
   - *Who has access*: **Anyone**. The passcode is what protects the data.
   - Click **Deploy** and copy the **Web app URL** (it ends in `/exec`).
7. In Rumah, choose **Connect Google Sheet**, paste the URL and enter the passcode.
   - **First device**: the Sheet is empty, so you enter household names (and can add sample data).
   - **Other household members**: open the same app address, connect with the same URL and passcode, and pick their name.

If you change `Code.gs` later:

1. Paste the new code and **Save**.
2. Select the function **`setup`** and click **Run**. It adds any new tabs and columns and never deletes data.
3. Select the function **`authorize`** and click **Run**. Approve any new permissions: Google Drive (item photos), triggers (daily reminders) and external requests (push notifications and Gemini).
4. Go to **Deploy, then Manage deployments, then Edit**, choose **Version: New version**, then **Deploy**. The URL stays the same.

> [!TIP]
> You can edit the Sheet directly, for example to bulk-edit prices. Leave the `id` column alone. Edited rows are picked up on the next sync; rows you delete by hand in the Sheet disappear from phones within 12 hours (or tap **Sync now**).

### Bringing in Daywell and Daymark data

In **Settings, then Bring in old apps**, pick whose data it is and choose the file:

- **Daywell**: the backup JSON from Daywell's Settings (spends, meals, weight, foods, targets, budgets). Spends come in as that person's personal spending.
- **Daymark**: Settings, then Export, then JSON (habits, to-dos, workouts, check-ins, gratitude, journal, XP). Journal notes are private, so that person must switch to themselves and set or unlock their journal passcode first.

Importing the same file twice updates records instead of doubling them.

### Privacy

Everyone in the household can see everything, **except journals**. Journal, gratitude and check-in text is encrypted on the phone with the person's own journal passcode before it reaches the Sheet, so even the Sheet only holds scrambled text.

> [!WARNING]
> A forgotten journal passcode cannot be recovered. The journal text is unreadable without it.

### Item photos

In Sheets mode, photos are saved in a Drive folder called **Rumah Photos**, shared as "anyone with the link can view", so everyone in the household sees them. On a device-only setup, a small copy is kept in the app instead.

### Daily notifications

Rumah sends its own notifications. You don't need another app. The phone can't wake itself up, so the Google Sheet sends one push a day, and it arrives even when Rumah is closed.

On iPhone this needs **iOS 16.4 or newer**, and Rumah has to be **on the Home Screen**:

1. In Safari, open Rumah, tap **Share**, then **Add to Home Screen**.
2. Open Rumah **from the Home Screen icon** (not from Safari).
3. Go to **Settings, then Notifications**, tap **Turn on for this iPhone** and allow notifications.
4. Pick a time and tap **Send a test**.

Each person turns it on on their own phone. The daily reminder lists what to buy, items that are expiring or past their after-opening date, and chores that are due. With **My habits, check-ins & to-dos** ticked, each person also gets their own nudges at the times set in **Me, then Settings** (habits still open, morning and evening check-in, gratitude, habit reminder times, timed to-dos), checked hourly and respecting quiet hours. Nothing is sent on days with nothing due. The Home Screen icon also shows a badge with the number of things to buy.

How it works:

- Each device uploads a small forecast snapshot to a hidden **Forecast** tab, so open Rumah now and then to keep it current.
- Devices are listed in a hidden **PushDevices** tab.
- The Sheet signs and encrypts each message with the standard Web Push protocol. Its key pair is created automatically and stored in Script Properties (`VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY`). If you delete these, every device has to turn notifications on again.

## 3. How predictions work

- Each item has an event log: *bought*, *used*, *finished*, *opened*, *stock count* and *thrown away*.
- **Usage rate** = units consumed in the last 180 days ÷ days since the first logged event. A lower stock count also counts as usage. Thrown-away stock counts as waste, not usage.
- When there is less than 3 weeks of history, the rate is blended with your manual "1 unit lasts about N days" estimate.
- **Days left** = stock ÷ rate. **Buy by** = run-out date − warning days. The default is 2 days, set in Settings; each item can override it.
- Status:
  - **Out**: no stock left.
  - **Low**: at or below the "Low at" amount, or within the warning days.
  - **Buy soon**: within the warning days + 7.
- *Out* and *Low* items appear on the shopping list automatically. You can hide one for 3 or 7 days.

### Loaves, bottles and other things used a bit at a time

An item can be split into portions in its edit form, under **Split into smaller portions?**. For example, *1 loaf has 14 slices*, or *1 bottle has 120 pumps*.

- **Used** then takes 1 slice (or whatever **Each "Used" tap takes** is set to), not the whole loaf.
- Stock shows as *1 loaf + 9 slices*. You can enter it as full loaves + slices left in the open one.
- **Low at** is in slices.
- Forecasts and the shopping list still count whole loaves.

For skincare, either use **Tap Used** with pumps, or keep **Days in use** (below), where the portions count is only used to estimate how long a bottle lasts.

### Skincare and other "days in use" items

Skincare items default to **Days in use**, so there is nothing to tap every day. Any item can be switched in its edit form.

- Tap **Open new** when you start a bottle. Tap **Finished one** when it runs out; if you have a spare, Rumah opens it automatically.
- **One lasts** is the average of the last 5 bottles, measured from opened to finished. Before any bottles are finished, it uses your "1 lasts about N days" value, or *uses per bottle ÷ routine* (AM + PM = 2 uses a day). After the first finished bottle, both are blended.
- **Days left** = what's left of the open bottle + spares × one lasts. The default warning is 7 days ahead.
- **Use within** (PAO, the open-jar symbol, for example 12M) gives a use-by date after opening, with a warning 14 days before it.
- **Used by** links an item to a person. In Inventory you can filter by person or by AM/PM routine, or group by **Who**.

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

### Design and releases

- UI rules (colours, type, spacing, cards, sheets, chips, "fewer alignment lines") live in [DESIGN.md](DESIGN.md). Follow it for every screen.
- The version in Settings is `1.<commit count> (<short sha>) · <build time>`, generated in `vite.config.ts`, so it bumps with every commit and build.
- Each release adds an entry at the top of `src/lib/changelog.ts` in plain language. The app shows it once in a "What's new" sheet after updating, and any time from the version line in Settings.
