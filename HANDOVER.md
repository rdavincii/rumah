# Rumah PWA — Project Handover & Architecture Guide (for Claude Code)

## 1. Repository & Deployment
- **Local Repo Path:** `C:\dev\rumah`
- **GitHub Repository:** `https://github.com/rdavincii/rumah.git` (branch: `main`)
- **Live Production URL:** `https://rdavincii.github.io/rumah/` (deployed automatically via GitHub Actions on push to `main`)
- **Current Version:** **v1.57** (section 12; version convention is `1.<commit-count>`, tracked in `src/lib/changelog.ts`)
- **Knowledge Graph:** `C:\dev\rumah\graphify-out\graph.json` & `GRAPH_REPORT.md` (run `graphify update .` after modifying code files)
- **Important Constraint:** Do **not** touch `d:\Google Drive\...\Daywell` or `Daymark` repos; all active work is in `C:\dev\rumah`.

---

## 2. Tech Stack & Commands
- **Frontend:** React 19 + TypeScript + Vite 8 + Tailwind CSS v4 + `vite-plugin-pwa`
- **Animations:** CSS (`src/index.css`) and one canvas for scans (`src/components/DotPhoto.tsx`). No animation library since v1.54.
- **Barcodes:** `zxing-wasm` (MIT), loaded only when a camera opens and kept offline by the service worker (`src/lib/readBarcode.ts`)
- **Charts & Icons:** our own dot charts (`src/components/Chart.tsx`, `src/components/Dots.tsx`), `lucide-react`. `recharts` is only imported by `BreakdownDonut.tsx`, which no page uses since v1.53.
- **Storage & Sync:** Offline-first `IndexedDB` (`idb`) + optimistic operation queue (`Op`: `upsert` | `delete` | `inc`) syncing to a Google Sheet via Google Apps Script (`apps-script/Code.gs`)
- **AI Backend (`apps-script/Code.gs`):** Proxies vision/text requests with hedged fallback across Gemini Flash → Gemma → GitHub Models (`gpt-4.1-mini` / `gpt-4o-mini`) → Groq (`llama-4-scout` + `gpt-oss-120b` / Whisper for voice)

### Standard Verification & Release Workflow
```powershell
cd C:\dev\rumah
npx tsc -b --noEmit
npx vitest run
npx vite build
graphify update .
git add -A
git commit -m "v1.XX: <summary>"
git push origin main
```
*(All 93 test files / 1,146 unit tests currently pass.)*

---

## 3. App Structure & Core Tabs
> **v1.53 changed the look and the menu.** Read section 8 and `DESIGN.md` first. The routes, data and rules below still hold; where a line below describes tabs, FABs, rings, donuts or colours, section 8 wins.

Rumah unifies household inventory, food & nutrition logging, personal habits/skincare/workouts/journal, and personal + household finances into 5 tabs (`src/components/Layout.tsx`):

1. **Today (`/#/` — `src/pages/Home.tsx`):**
   - Sticky `PageHeader`, rearrangeable dashboard (`src/lib/todayLayout.ts`).
   - Status chips (`expiring`, `running low`, `chores due`), `QuickAddAll`, `TodayFoodCard`, `TodaySkincare` (compact rows for **Morning**, **Night**, and **Bath & body**), `TodayCheckin` (with daily deterministic motivational quote + Journal link), `TodayWorkout`, `TodayKcalWidget`, `TodayWater`, `Running low` / `Use soon` items, `Chores today`, and `Groceries this month`.
   - Floating action button (FAB) is intentionally hidden on Today.
   - Double-clicking (or tapping the active tab on) the bottom nav bar scrolls smoothly to the top.

2. **Home (`/#/inventory`, `/#/shopping`, `/#/chores`, `/#/item/:id`):**
   - **Inventory (`src/pages/Inventory.tsx`):**
     - 3-row horizontal pill filter bar (Row 1: `All`, `Running low`, `Expiring`, `Needs details`; Row 2: Categories; Row 3: Members + `AM`/`PM` when `All` or `Skincare` is selected).
     - Sort modes (`src/pages/Inventory.tsx`): Drag order, Percentage left (`openPackPercent`), Name, or Expiry date (keeping category sections intact).
     - 4 view modes (`src/components/ItemViews.tsx`, `src/components/ItemCard.tsx`): List, 2× Grid, 3× Small Grid, Details.
     - Grid tiles (`ItemGrid` / `ItemSmallGrid`) place a circular SVG percentage donut (`PackPercentDonut` — red `<25%`, orange `<55%`, yellow `<100%`, solid green `#34c759` at `100%` with contrast text), single tick (`✓` Used / `+1` Count use) button, and trolley (`🛒` Buy) button on the bottom overlay of the product image, with a 2-line clamped title and pinned weight/size label (`itemDisplayParts`).
   - **Item Detail (`src/pages/ItemDetail.tsx`) & Editor (`src/components/ItemFormSheet.tsx`):**
     - Header shows `title`, `sizeLabel` (auto-appends `g` if plain number), and single-line nutrition (`Per loaf: 30 kcal · P 7g · C 12g · F 1g`).
     - Top-right **Pencil** icon (and floating Pencil FAB on `/item/:id`) opens `ItemFormSheet`.
     - **Photo Studio (`ProductPhotoPickerSheet` in `ItemFormSheet.tsx` + `src/lib/off.ts`):**
       - Automatically searches Open Food Facts' fast Search-a-licious API (`search.openfoodfacts.org`) + Lotus's Malaysia (`Code.gs` `searchProductPhotos`) when an item has no photo, placing the best match on a `#ffffff` white square canvas (`fetchPhotoOnWhiteCanvas`).
       - Includes **Paste image** from clipboard (`navigator.clipboard.read` + `paste` event listener) and a **Center & resize on white background** studio (drag to reposition + `40%–130%` scale slider).
     - **Tracking & Portions (`ItemFormSheet.tsx`, `src/lib/uses.ts`, `src/lib/predict.ts`):**
       - Merged section for portions (`1 loaf has 14 slices`), `Days in use` vs `Tap "Used"`, `Count uses` toggle, `Uses per pack`, and `Current % left` (`packPercent`, e.g. `80%` full bottle scales remaining uses and scales the first finished bottle by `100 / packPercent` to learn full-pack capacity).
     - **Collapsible History (`ItemDetail.tsx`):** Shows latest 5 events with `Show all N`, individual delete (`×`), and a `Reset` button with confirmation.

3. **Food (`/#/food`, `/#/food/library`, `/#/food/settings`):**
   - **Food Home (`src/pages/food/FoodHome.tsx`):**
     - Calorie ring, macro bars, quick-log text + MealBuilder (`src/pages/food/MealBuilder.tsx`), hold-to-talk voice logging (`src/pages/food/VoiceLog.tsx`), and Meals by type (`Breakfast`, `Lunch`, `Dinner`, `Snack`).
     - Meals logged from Inventory or matching an inventory item automatically display the inventory item's photo (`inventoryPhotoForMeal` in `src/lib/food/stockMeals.ts`).
   - **Food FAB (`src/components/FoodFab.tsx`):**
     - Uses `HoldMenuFab` (`Photo`, `Gallery`, `Voice`, `Type it`, `My recipes`).
     - `Gallery` opens the native file picker in one tap and starts scanning immediately.
     - `My recipes` opens `RecipeSheet` (`src/pages/food/AddSheets.tsx`).
   - **Recipes & My Foods (`src/pages/food/FoodLibrary.tsx`):**
     - Supports List & 2× Grid view for recipes, unit selector (`senduk`, `cawan`, `sudu`, `slice`, `piece`, `g`, `ml`) with automatic macro scaling (`src/lib/food/recipe.ts`), and auto-populates 4 sample Malaysian recipes (`buildSampleRecipes` in `src/lib/seed.ts`: *Nasi Goreng Kampung*, *Maggi Kari Telur*, *Sardin Masak Sambal & Nasi*, *Roti Bakar & Telur Separuh Masak*).

4. **Me (`/#/me`, `/#/me/skincare`, `/#/me/habits`, `/#/me/workout`, `/#/me/journal`, `/#/me/progress`, `/#/me/badges`):**
   - **Me Home (`src/features/me/MeRoutes.tsx`):**
     - Compact `TodayHabits` (`HabitRow` with `compact` prop), `TodayGame`, `TodayCheckin` + `TodayWater`, `TodayWorkout`, and `TodaySkincareWeek`.
   - **Skincare (`src/features/me/skincare/SkincarePage.tsx`, `WeekStrip.tsx`, `RoutineEditor.tsx`, `src/lib/me/skincareRoutine.ts`):**
     - Unified card combining **Your week** (`<` / `>` week navigation arrows), **Day / Night / Bath & body** segmented control, and the step list for the selected day.
     - Clicking any weekday pill (`Mon`–`Sun`) in `WeekStrip` (or using the day dropdown next to the routine title) selects that day to view or edit its routine.
     - Step number circles (`1`, `2`, `3`…) are clickable to tick individual steps; ticking all steps automatically marks the routine `Done` for that day (`logSkincare`).
     - `RoutineEditor` includes a **Day to edit** bar (`All days | Mon | Tue | Wed | Thu | Fri | Sat | Sun`) to toggle steps per weekday, and `InventoryItemSelect` shows all skincare, bath, and toiletries items in a 3× grid without a 12-item cap.

5. **Money (`/#/spending` — `src/pages/Spending.tsx`, `src/pages/money/*`):**
   - **Week Card (`src/pages/money/WeekCard.tsx`):** `<` / `>` week navigation, centered week title, and `% vs week before` badge aligned on the same row as the weekly RM total.
   - **Merged Monthly Spend & Breakdown Card (`src/pages/Spending.tsx`):** Switches in-place between `Months` (stacked bar chart), `By category` (donut + breakdown), and `By shop` (donut + breakdown).
   - **Accounting Alignment & Title Case (`src/pages/money/rows.tsx`):**
     - `AccountingRM` aligns `RM` on the left and tabular numerals on the right (`RM  19.83`).
     - `titleCaseWords` formats descriptions in Title Case (`Munchy's Oatkrunch`) with subtitle order `Date · Payment Method · Shop`.
   - **Money FAB (`src/pages/money/MoneyFab.tsx`):**
     - Uses `HoldMenuFab` (`Scan camera`, `Scan gallery`, `Statement / PDF`, `Add manually`).
     - `Scan gallery` and `Statement / PDF` open the native file picker in one tap and start reading immediately.
   - **Bank Statement & Transaction Scanner (`src/components/statement/StatementReview.tsx`, `src/lib/statement.ts`):**
     - See section 12. Reads PDFs and CSVs from their own text on the device; the AI only names shops and picks categories.
     - Every statement is kept under Money, Bank statements (`/#/spending/statements`), where its lines can be edited, taken out of Money, put in, or the statement deleted.

---

## 4. Cross-Feature Integrations (Log Once, Reflect Everywhere)
1. **Receipt Scan → Money + Inventory + Food (`src/components/receipt/ReceiptReview.tsx`, `src/lib/receiptSave.ts`):**
   - One receipt scan creates 1 Expense in Money, restocks matched Groceries in Inventory (updating `Purchase` price history & learning `receiptNames`), ticks items off the Shopping List, and logs Meals to Food with their prices and AI macros.
   - Sticky **Save receipt · RM X.XX** button at the bottom of `ReceiptReview` (plus top-right Save).
2. **Skincare Routine ↔ Inventory (`src/lib/me/actions.ts`, `src/lib/me/skincareUsage.ts`, `src/lib/me/skincareRoutine.ts`, `src/components/ItemFormSheet.tsx`):**
   - Two-way sync between an item's `routine` (`am` / `pm` / `both`) + `routineDays` in `ItemFormSheet` and the user's `SkincarePage` steps (`deriveItemRoutineFromSteps`, `syncItemRoutineIntoSteps`, `mergeInventoryIntoRoutines`).
   - Ticking Morning, Night, or Bath & body Done automatically deducts 1 use/portion from linked inventory items and increments `counted` uses for items with `countUses` enabled (reversible on untick).
3. **Habits ↔ Inventory ↔ Food (`src/features/me/habits/HabitForm.tsx`, `src/lib/me/actions.ts` `syncHabitItemUsage`):**
   - Linking a habit to an inventory item (`habit.item_id`, e.g., Mouthwash or Protein Shake) automatically deducts stock, increments `counted` uses, and logs a meal to Food (if `eatLogPref` is on) whenever the habit is ticked Done.
4. **Inventory "Used" → Food Diary (`src/pages/food/stockLog.ts`, `src/lib/food/stockMeals.ts`):**
   - Tapping `Used` on a food item in Inventory logs the portion and macros to Food (with its product photo).

---

## 5. Key UI & Motion Conventions
- **Hold-to-open FAB (`src/components/HoldMenuFab.tsx`):** Shared across Home, Food, Me, and Money. Tap runs the active default action; press-and-hold (400ms) fans out the pill stack; selecting an option runs it and saves it as the new default in `localStorage`.
- **Live 4:3 Portrait Camera (`src/components/LiveCamera.tsx`):**
  - Centered portrait 3:4 (`aspect-[3/4] max-w-[300px]`) viewfinder with the `Photos`, `Shutter`, and `Camera` buttons in an external dock below the camera frame.
  - Real-time canvas frame analysis (`analyzeVideoFrame`) shows a yellow receipt quadrilateral (`target="receipt"`) or green circular plate ring (`target="plate"`) **only** when a real receipt or plate is detected in the video feed.
- **Sheets (`src/components/ui.tsx` & `src/features/me/ui/Sheet.tsx`):**
  - Drawn in `document.body`, never inside a header or card (section 10).
  - Lock background page scroll while open and reset `scrollTop = 0` on both `bodyRef` and any nested `.overflow-y-auto` elements on open so sheets always start from the top.
- **Swipe Actions (`src/components/SwipeActions.tsx`):**
  - Swipe right (`dx > 0`) = **Delete** (red); swipe left (`dx < 0`) = **Edit** (grey).
- **Date & Number Inputs (`src/components/DateTimeField.tsx`, `src/lib/decimal.ts`):**
  - `NumericDateInput` uses `DD/MM/YYYY` with persistent slashes (`/ auto-advance`), `Today` quick button, and `2-digit` year expansion (`26` → `2026`).
  - Number inputs select-all on focus (`selectOnFocusProps`) so typing overwrites existing digits cleanly.

---

## 6. v1.51 (released 25 Dec 2026)
Types, tests (929) and build passed before release. `apps-script/Code.gs` changed, so it must be pasted into the Sheet's Apps Script and redeployed (README, "If you change Code.gs later") for the server-side fixes to take effect. The app works with the old script too.

### Load speed
- `src/app/chunks.ts` lists every on-demand part (Money, Food, Me, Settings, Setup, item form, scan, receipt, statement). `App.tsx` and `src/app/sheets.tsx` load them with `lazy()`; `preloadChunks()` warms them when idle. Main bundle 1,537 kB to about 850 kB.
- Recharts is no longer on Today (`MonthBars` in `Home.tsx` is plain CSS) and Item detail loads `src/pages/item/PriceChart.tsx` on demand.
- `src/components/scanMotion.ts` holds the count-up and stagger hooks (Anime.js itself was removed in v1.54).
- `src/lib/theme.ts` holds `getTheme` / `applyTheme` (moved out of Settings so the shell does not load the page).

### Store and sync (`src/lib/store.ts`, `src/lib/ops.ts`, `src/lib/db.ts`, `apps-script/Code.gs`)
- Every queued op gets an `oid`. Code.gs keeps applied ids in a hidden `Applied` tab and skips repeats, so a re-sent batch cannot change stock twice.
- Each confirmed batch is saved before the next is sent; a failed pass shows what the Sheet confirmed.
- In Sheets mode a change writes only the queue to IndexedDB (`saveQueue`), not all tables.
- `shareTables` keeps row and array identity when a sync brings back the same content, so lists do not redraw.
- Storage failures set `state.storageError` (banner in `Layout.tsx`); the app still starts when IndexedDB cannot open.
- Pull and push have a 120 s limit; retries back off from 20 s up to 5 min.
- `CREATE_FIELD` (types.ts and Code.gs): a partial upsert for a deleted item, event, purchase or chore is dropped instead of creating a half-empty row.
- Code.gs: delete rewrites write first and then clear the tail; a delete plus a new column in one batch no longer throws; push reads its reply under the lock.
- Settings "Connect Google Sheet": a first upload that failed half-way resumes on retry.

### Render speed
- `useAppSelector` in `src/app/state.ts` subscribes to one part of the state; `useMe`, `useMissing` and `useForecasts` use it.
- `forecastsFor` is one shared cache for every caller and keeps unchanged forecast objects; `ItemRow`, `ItemTile`, `SmallTile`, `ItemDetailsRow` are `memo`.

### Data fixes
- Routine and habit ticks deduct stock only for items with portions (or whole-unit food for habits); otherwise a zero-quantity `used` marker (`skincareUsage.ts`, `me/actions.ts`).
- `buyItem` clears a stale expiry when restocking from zero; same receipt name twice creates one item; "Log again" drops the stock link on copied components; the item form only writes the routine into the current member's own profile and only when it changed; waste is bucketed by local month; habit meals use the device time zone.

### Screens
- `useScrollMemory` in `Layout.tsx`: new page at the top, Back restores the position.
- Inventory list row: name on its own line, badges below. `.row-in` got a shrinkable column (rows were pushing buttons off the edge).
- Rows no longer animate in on first load, on a filter change or when a sheet opens (`markRouteChange`).
- Swipe tips corrected (left = Shopping list / Edit, right = Delete). Duplicate `ConfirmHost` removed from To-do. Garbled "goal reached" text fixed.

### Known, not done
All six items listed here were fixed in v1.52 (section 7).

## 7. v1.52 (25 Dec 2026)
- **Buy, then scan:** `receiptSave.ts` takes `purchases` and claims a same-day hand-ticked purchase (no `receiptId`) for the receipt; only units beyond it are added to stock. Stock events of a purchase have fixed ids (`boughtEventId`, `moreEventId` in `actions.ts`).
- **Deleting gives stock back:** receipt spends (`receiptSpendDeleteOps` in `pages/money/model.ts`) and meals (`mealStockBackOps` in `lib/food/inventoryParts.ts`). A meal made by a "Used" tap asks first in `MealSheet`.
- **Today groceries** use `spendEntries`, the same source as Money.
- **Resting skin:** `restingItemIds` in `skincareUsage.ts`; the night that stung still counts.
- **Two tabs:** the unsent queue is merged with the one on disk in one transaction (`db.ts`), and only one tab syncs at a time (`syncLock`, Web Locks).
- **Dialogs:** never use `confirm()` or `alert()`; use `await askConfirm({...})` from `features/me/ui/Confirm.tsx`.
- **Empty screens:** `<Empty figure="basket|drawer|plot">` draws a Hairline figure (`@lucasmarkes/hairline`, MIT, own 10 kB chunk). Only for a whole tab that is empty.
- **Looked at and left out:** Astryx (`@astryxdesign/core`). One Button is 66 kB of JS plus 54 kB of CSS (gzip), and it would replace our own design system.

### Known, not done
- Deleting a single purchase (not a receipt) in Money leaves the stock it added.
- Local-only mode (no Sheet) with two tabs open: the last tab to save wins.
- Changing a habit's linked item after ticking it: un-ticking does not give back what the old item lost.
- A second toast replaces the first, so the first Undo is gone.
- `FoodHome` re-renders on every key typed in the quick-add box.

## 8. v1.53 (25 Dec 2026): the Dot board redesign
- **Look:** chosen by the owner. Near-black cards, white dots, one gold. All rules in `DESIGN.md`. Theme setting is unchanged (`system` by default).
- **Menu (`Layout.tsx`):** Today, Kitchen, Me, Money, plus Add in the middle. All old addresses still work: `/inventory`, `/shopping` and `/food` are Kitchen's three pages, `/chores` opens from Today. From 768 px there is a side menu; from 1024 px `useWide` (`src/lib/useMedia.ts`) puts pages in two columns.
- **Add (`QuickAddAll.tsx`) and Find (`FindSheet.tsx`, `src/lib/find.ts`):** one sheet each, for the whole app. Add opens on the part that fits the page you are on. The old round buttons are gone from the pages.
- **Dots:** `src/lib/dots.ts` (tested in `tests/dots.test.ts`) and `src/components/Dots.tsx` (`Figure`, `CountFigure`, `Gauge`, `DotSpinner`), `DotAmount.tsx`.
- **Stock (`Shelf.tsx`, `usePull.ts`, `src/lib/pour.ts`):** the default view is gauges (`shelf` in the code). A pull turns into whole steps of the item's own amount and goes through the same `used` path as the button, so meals, uses and Undo all work. The view is saved under a new key, `rumah.view.stock`, so everyone starts on the gauges once.
- **Today (`Home.tsx`, `DayShelf.tsx`, `src/lib/todayLayout.ts`):** one card with calories and a gauge per tracker, then to-dos, stock, list and groceries. An older saved order is carried over.
- **Money (`Spending.tsx`, `SpendChart.tsx`, `BreakdownList.tsx`, `BudgetShelf.tsx`):** one chart; the month you touch drives everything below it.
- **Habits (`HabitShelf.tsx`, `Flower.tsx`):** plants in dots. One tap ticks; for counted habits it adds a round step (`habitStep`).
- **Hot reload:** after editing many files at once the dev page can go blank with "useSheets outside SheetsProvider". It is only the hot reload; reload the page.
- **No longer used by any page, still in the repo:** `BreakdownDonut.tsx` (and with it `recharts`), `HoldMenuFab.tsx`, `FoodFab.tsx`, `MoneyFab.tsx`, `TodayMeSummary.tsx`, `ProgressRing.tsx`.

## 9. v1.54 (25 Dec 2026): sounds, shapes and scanning
No change to `Code.gs`: everything goes through its existing `ai`, `parseReceipt` and `identifyProduct` actions. New columns (`items.shape`, `receipts.storeRead`) are added to the Sheet by the script itself.

- **Sounds (`src/lib/sfx.ts`):** made in the browser, no files. `startSfx` listens in one place: switches, choices, tabs and things that open click by themselves, typing ticks softly. A button with its own sound says so with `data-sfx="tick"`; code calls `play('water')`. Several sounds in one moment become the most important one (`RANK`). They follow the phone's silent switch. Setting: `rumah.sfx` on the device, screen in `pages/settings/SoundSettings.tsx`.
- **Shapes (`src/lib/shapes.ts`):** 39 drawings on an 11 by 14 grid. `guessShape` goes by name (English and Malay), then unit, then kind. `Item.shape` is the person's own pick (`ShapeSheet.tsx`). The opened item uses its photo instead (`ItemGauge.tsx`, `dotPhoto.ts`), if the photo's pixels can be read.
- **Scan picture (`DotPhoto.tsx`):** `read` = the gold line, `found` = the found places light up. Only places the reader really gave are lit; made-up ones are dropped (`parseSpot`, `lineSpots`).
- **Meals:** `ai.ts` asks for a place, weight and other possible foods. `scanToDraft` turns them into rows; `portionSize.ts` does Small, Normal and Big without drift. Notes for the screen live in `Draft.scan` and are never saved.
- **Receipts:** `receiptScan.ts` asks once with short keys, adds the lines up (`receiptGap`, `settle`) and reads again only when they do not make the total. `receiptCheck.ts` decides which lines are worth a look, `ReceiptCheck.tsx` draws them.
- **Learning, with nothing extra stored:** `scanMemory.ts` reads corrections back from saved meals (`MealComponent.seen` is the name the scan gave), `receiptMemory.ts` from saved receipts (`ExpenseLine.raw`, `Receipt.storeRead`). Order for a receipt line: learned name, barcode, where it went last time, the reader's pick, the closest name.
- **What is sent to the AI:** the photo, plus the names of up to 220 stock items with a receipt, and the foods this person logs often with a meal photo.
- **Barcodes (`barcode.ts`, `off.ts`):** four free databases at the same time, answers kept on the device (90 days, one day for "not found"). Unknown codes go to a photo of the pack or of its nutrition table (`food/label.ts`).
- **Speed:** short requests at the `minimal` level, a backup request after 9 s for photos, and `warm.ts` wakes the script when a camera opens.
- **Testing scans without a Sheet:** a small local server that answers `ping`, `pull`, `push` and `ai` with fixed replies is enough; connect to it from a fresh `*.localhost` address so no real data is touched.
- **Not tested here:** a real iPhone camera, a real Sheet with real AI answers, and how the sounds are on the phone's speaker.

## 10. v1.55 (25 Dec 2026): receipts from the iPhone Shortcut, surer meal scans, kept receipt photos
**`Code.gs` changed: paste it into the Sheet once** (Settings, Send photos to Rumah, has a copy button; it shows only while the script is older). The app works with the old script too: receipts from the Shortcut just do not arrive, and receipt photos wait on the phone. The meal scan is better with either script.

- **One Shortcut, one request** (`shareMeal`), so nobody rebuilds anything. The script asks the AI once what the photo is. Meal: logged as before (`needsReview`). Receipt: a row in the new **Inbox** tab (`inbox`: `memberId, ts, kind, store, total, date, fileId`). Unclear, or AI busy: an Inbox row of kind `photo`.
- **Private photos:** Inbox photos are not shared by link. The app gets one through `sharedPhoto` (passcode needed), and the script only opens files that an Inbox row names and that lie in "Rumah Photos". The Shortcut's token can send, never read.
- **In the app:** `src/lib/inbox.ts` (what waits for me, taking it off, fetching the photo once), `src/pages/money/WaitingPhotos.tsx` (To check, on top of Money), a badge on the Money tab. A receipt opens the normal `ReceiptReview`; a `photo` runs the normal meal photo scan, which tells the two apart, with the time it was sent.
- **Saving removes the Inbox row in the same step** (`inboxDoneOps`), so one Undo brings both back. Closing early leaves it on the list. The photo stays in Drive.
- **`SentPhoto`** (`inboxId`, `at`) is what travels with a photo through the scan, the job tray and the review.
- **Testing the script without Google:** `tests/fakeGoogle.ts` runs the real `Code.gs` from `doPost` down against an in-memory Sheet, Drive and AI. `tests/shortcutInbox.test.ts` uses it; put behind a small local server it also works as the app's Sheet.
- **Not tested here:** a real iPhone (camera, Shortcut), the real Sheet, Drive and AI.

### Meal scan: "no meal" when there was one
- **Causes, each reproduced in `tests/food/mealScan.test.ts`:** a cut-off AI answer was read as its first food row; a dish name without rows, or a label like "Food" or none at all, counted as nothing; a weak backup AI that said "none" first beat the good answer that came seconds later.
- **`parsePhotoScan`** goes by the foods, not the label. **`hedged(…, good)`**: an answer that is not good only counts when no better one can still come. **`scanFoodPhoto`** looks again (`lookAgain`: simpler question, stronger AI, `aiSkip: ['Gemini Lite']`, or the quick one again when that is busy) after "none" or a cut-off answer; its `seen` is what the screen quotes. An error in the second look is shown as busy, never as "no food".
- **Script:** `closeJson_` closes a cut-off answer after its last finished value, answers may be longer (8,192 tokens for Gemini, 4,096 for the backups), and `parseShareScan_` follows the same rules.
- **No dead end (`PhotoSheet`):** the photo stays, with What did you eat? (`namedDraft`: known food, else `estimateFood`, 15 s at most), Try again, Fill in myself and Another photo.
- **Blank photos:** `prepareImage` checks its own picture (`isFlat`) and tries once more through an `<img>`; canvases are given back at once, because iPhones run out of room for them. Suspected on iPhone, not seen here.

### Receipt photos (`src/lib/receiptPhotos.ts`)
- **Keep the receipt photo** in the receipt check, on until switched off, remembered per phone. `receipts.fileId` names a private file in "Rumah Photos" (script action `keepPhoto`, its own action so an older script refuses instead of sharing it). `sharedPhoto` opens it by receipt id. A photo from To check keeps its file.
- **Never lost on the way:** the photo waits in IndexedDB (`keptPhotos`) and is sent after saving, 8 s after opening Rumah and when back online. It is dropped without uploading when its receipt was undone, and `CREATE_FIELD` (`receipts: 'date'`) stops a late one from bringing the receipt back, in the app and the script.
- **Check it later** puts the photo on To check like one from the Shortcut.
- **Seeing it:** Receipt photo in the spend's sheet (`ReceiptPhotoRow`, `PhotoViewer`; tap for twice the size). Deleting a receipt leaves its file in Drive, like meal and item photos.

### Sheets
- **`Sheet` is drawn in `document.body`** (`createPortal`). Drawn in place, one opened from the page header sat in the header's layer, so the tab bar covered its foot: that hid Settings on iPhone. Inside a native `<dialog>` (My day) `SheetHost` names that dialog instead.

- **Statements:** the gaps listed here before (CSV amounts, one amount column, dates in words, long and locked PDFs) are fixed in v1.57, section 12.

## 11. v1.56 (26 Dec 2026): the wax seal logo
- **Source:** `scripts/logo-seal.png` (662 px, cut out from the user's own picture). `npm run icons` (`scripts/make-icons.py`, needs Python with Pillow) makes every icon in `public/` from it.
- **Icons:** `icon-192` / `icon-512` and `favicon.png` are see-through; `apple-touch-icon` (seal at 90%) and `icon-maskable-512` (78%, Android's safe circle) stand on `#0a0a0b`. The two 512 px ones are not precached: only the system asks for them, at install.
- **In the app:** `src/components/Logo.tsx` (uses `icon-192.png`) in the laptop menu, setup, the Who's using Rumah screen and at the foot of Settings.
- **iPhone:** the Home Screen picture is fixed when the app is added. Adding it again makes a second app with its own storage, so connect that one before removing the old one; removing it erases what was not synced.

## 12. v1.57 (26 Dec 2026): bank statements, read properly and kept
### Reading (all on the device, no AI needed for amounts)
- **`src/lib/pdfText.ts`** opens a PDF with `pdfjs-dist` (Apache-2.0, legacy build, loaded only when a PDF is picked; engine and worker, about 1.7 MB, are precached so it works offline). Locked PDFs ask for the password (`LockedPdfError`); it is never stored or sent.
- **`src/lib/statementText.ts`** turns positioned words into transactions: columns by their heading (Malay or English), dates in any usual form, the wording on the lines below, repeated page feet dropped. `proveRows` walks the running balance: it settles the direction where the bank prints none and marks lines that do not fit (`off`).
- **`src/lib/statementNames.ts`** `describe()` splits the bank's wording into `who` (shop, company or person), `what` (what it was for), category, how it was paid, and `own` (moving your own money or paying a card).
- **`src/lib/statementRead.ts`** joins it up. The AI gets only the wording of new names (long numbers blanked, 40 at a time) and may improve who, what and category; a name that is not printed on the line is refused. It reads amounts itself only for screenshots, scanned PDFs and layouts the reader does not understand. Without AI the phone's own names are used.
- **Several files:** `splitFiles`. Every PDF or CSV is a statement of its own; screenshots are pages of one, and overlapping lines are counted once.
- **Learning:** `statementMemory` takes who, what and category from what is in Money already, by the bank's wording (`printed`).

### Where it is kept (`src/lib/statement.ts`)
- A statement is a row in the `receipts` table with `kind: 'statement'`, `state: 'new' | 'done'` and `rows` (lines **not** in Money, packed to fit one cell, at most 800). Lines in Money are ordinary expenses and incomes with `statementId` and `printed`. **No change to `Code.gs`:** it adds new columns by itself. Code that lists receipts must skip `kind: 'statement'` (`isStatement`).
- Expense: `merchant` = who, `item` = what. Income: `from` = who (new field), `source` = kind of income, `notes` = what for.
- Stored as soon as it is read, so closing the sheet or the app loses nothing. Scanning the same one again replaces an unchecked one; with nothing new to add it is not kept.
- `takeOutOps`, `putInOps`, `deleteStatementOps` (Money entries stay), `tidyOldOps` (moves the names from imports before v1.57 and groups them as "Earlier scans").

### Screens
- `src/pages/money/Statements.tsx` (list and one statement), `src/components/statement/StatementReview.tsx` and `RowCard.tsx` (checking), `StatementLink.tsx`, `StatementLineRow.tsx` (in the spend editor, back to its statement). Unchecked ones are on Money under To check.
- `Sheet` has `closeLabel` ("Later" where closing keeps the work).

### Tested, and not
- Seven made-up PDFs in `tests/fixtures/statements` (Maybank short, long and locked, CIMB, Public Bank, a card, Touch 'n Go; every name in them is invented) and a round trip through the real `Code.gs`. The locked one opens with `01JAN1990`.
- **Not tested:** real statements from a bank, a real iPhone, and the real AI. If a bank's layout is misread, add a made-up PDF with the same layout as a fixture first.
