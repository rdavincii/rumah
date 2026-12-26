// What's new, newest first. Each release adds one entry at the top, written for the person using the app:
// short, plain sentences about what they can now do or will notice. No commit hashes or code names.
// The version is the app version shown in Settings (1.<commit count>); the date is the release day.

export interface ChangelogEntry {
  version: string;
  /** ISO date, yyyy-mm-dd. */
  date: string;
  items: string[];
}

export const changelog: ChangelogEntry[] = [
  {
    version: '1.57',
    date: '2026-12-26',
    items: [
      'Bank statements now go in the right place: the shop or person has its own field, and the name says what it was for. "ZUS Coffee" is the shop, "Coffee" is the name.',
      'Every statement you scan is kept in Money, under Bank statements. Open one to see its lines, change them, take one or all of them out of Money again, or add what you left out.',
      'Scanned statements before this version? Open Bank statements and tap Tidy up. It moves the shops and people to their own field in one go, and you can undo it.',
      'PDF and CSV statements are read from the text of the bank, not guessed from a picture, so amounts and dates are the ones printed. Rumah checks them against the balance on the statement and tells you if a line does not fit.',
      'Locked PDFs open too. Type the password from your bank. It is only used on your phone, to open the file.',
      'Pick several screenshots or PDFs at once. A line that is on two screenshots is counted once, and every PDF becomes a statement of its own.',
      'Fix a shop once and use it for every line like it. Next time, Rumah remembers.',
      'Moving money between your own accounts and paying your card are no longer counted as spending. They are not ticked, and you decide.',
      'You can close a statement halfway. It waits in Money, under To check, with your changes.',
      'Income has a From field, for the person or company it came from.',
    ],
  },
  {
    version: '1.56',
    date: '2026-12-26',
    items: [
      'Rumah has a new logo: a red wax seal with gold letters. You see it on the Home Screen, in the browser tab, in the laptop menu and at the foot of Settings.',
      'An iPhone keeps the old picture until you add Rumah to the Home Screen again. Keep the old one until the new one is connected to your Sheet and shows everything.',
    ],
  },
  {
    version: '1.55',
    date: '2026-12-25',
    items: [
      'Meal photos no longer end in "no food found" so easily. If the first look finds nothing, Rumah looks again more carefully by itself.',
      'Still nothing? Your photo stays on the screen. Type what you ate, for example nasi lemak ayam, and Rumah keeps the photo and looks up the calories.',
      'Keep the photo of a receipt: switch it on or off while you check the receipt. Open it again later from the spend in Money.',
      'No time to check a receipt now? Tap Keep the photo, check it later. It waits in Money, under To check.',
      'On iPhone, Settings and other panels opened from the top of a page are no longer hidden behind the tab bar.',
      'Send receipts to Rumah from the Photos app with the same "Log to Rumah" Shortcut you use for meals. Rumah works out which is which.',
      'A receipt you sent waits on top of Money, under To check, and the Money tab shows how many. Tap it to see every line, then save. Nothing is added before that.',
      'If the AI is busy or the photo is not clear, it is no longer logged as an unknown meal. It waits in Money so you can read it again.',
      'Receipt photos are kept private in your Google Drive.',
      'Already have the Shortcut? There is nothing to change in it. Your Google script does need the new version once: Settings, Send photos to Rumah, shows how and lets you copy it.',
    ],
  },
  {
    version: '1.54',
    date: '2026-12-25',
    items: [
      'Rumah has soft sounds: switching tabs, typing, scanning, water, habits, ticking the list, saving and undo. Turn them off or change how loud they are in Settings, under Sounds.',
      'Stock is drawn in the shape of the thing: a bottle, an egg, a loaf, a packet. Rumah guesses from the name. Tap an item, then Shape, to pick another.',
      'Open an item that has a photo and you see the photo itself in dots, filled to what is left.',
      'When you scan, a gold line turns your photo into dots. What was found lights up in gold, then the total counts up.',
      'After a meal photo, every food has its own row. Tap Small, Normal or Big, take one out, or pick another food when Rumah is not sure. The calories follow at once.',
      'After a receipt photo you only see the lines worth a look, each with its piece of the receipt. The rest is folded away.',
      'Rumah adds up the receipt and tells you if it matches the printed total. If not, it reads the photo again by itself.',
      'Rumah remembers what you fix: food names, portions, which item a receipt line is, the shop and how you paid there.',
      'Barcodes are read faster and in more ways: at an angle, slightly blurred or upside down.',
      'A barcode nobody knows? Take one photo of the pack, or of its nutrition table, and Rumah fills in the rest. Next time it knows the code.',
    ],
  },
  {
    version: '1.53',
    date: '2026-12-25',
    items: [
      'Rumah has a whole new look: a dark board where figures, charts and stock levels are made of small dots, with gold for what matters. Light still works, in Settings.',
      'The menu is now Today, Kitchen, Me and Money, with a round Add button in the middle. Kitchen holds Stock, List and Meals.',
      'Add opens one sheet for everything. Type "nasi lemak rm5" or "call mum tmr 7pm" and Rumah works out what it is.',
      'Find looks through items, foods, spending, habits and pages. Tap the magnifying glass, or press / on a laptop.',
      'Stock shows each item as a gauge. Tap one to open it in place, or press and pull it down to use some.',
      'Today is shorter: calories, water, habits, skincare and journal are gauges on one card. Tap one to open it there.',
      'Put a finger on any chart to read a day or a month. In Money, the list under the chart follows the month you pick.',
      'Tick an item on the list and buy it there, with the price filled in.',
      'Each habit is a plant that grows with your streak and blooms in colour when you tick it.',
      'On a laptop there is a side menu, and pages use two columns.',
    ],
  },
  {
    version: '1.52',
    date: '2026-12-25',
    items: [
      'Ticking something off the Shopping list and then scanning its receipt on the same day now counts it once.',
      'Deleting a meal puts its food back in stock. If you logged it by tapping Used, Rumah asks first.',
      'Deleting a receipt in Money also takes its items back out of stock.',
      '"Groceries this month" on Today now shows the same total as Money.',
      'On nights when your skin is resting from irritation, retinol and acids no longer count as used.',
      'With Rumah open in two tabs, changes waiting to sync are no longer lost.',
      'Questions like "Delete this?" now open as a sheet inside the app, not a browser pop-up.',
      'The "how much is left" ring on item tiles is easier to read, and small buttons are easier to tap.',
      'Empty Shopping, Inventory and Money pages have a small drawing that moves when you touch it.',
      'The water card settles after a few seconds instead of moving all the time.',
    ],
  },
  {
    version: '1.51',
    date: '2026-12-25',
    items: [
      'Rumah opens faster: the first screen is about 45% smaller, and the other tabs and sheets load quietly in the background.',
      'Item names in the Inventory list are no longer cut short by the "Buy soon" and "Needs details" labels, which now sit on their own line.',
      'Opening a page starts at the top, and Back returns to where you were.',
      'Ticking a skincare routine or a linked habit no longer takes a whole bottle from stock. Only items split into portions lose a portion; "Count uses" items just count the use.',
      'Safer sync on a weak signal: a change that gets sent twice is applied once, so stock is not taken off twice. This needs the updated Apps Script (see README).',
      'If this phone cannot save your data (storage full or blocked), Rumah now tells you instead of failing silently.',
      'Restocking an item that ran out no longer keeps the old pack’s expiry date.',
      'The same product printed twice on a receipt becomes one item, not two.',
      'Swipe tips now match what swiping does: left for Shopping list and Edit, right to delete.',
      'Item actions (Add to list, Skip, Thrown away) wrap onto a second line so none is hidden.',
    ],
  },
  {
    version: '1.50',
    date: '2026-12-23',
    items: [
      'Today’s Skincare card now labels Morning (instead of Day) and includes Bath & body right below Night.',
      'Clickable step numbers in Skincare: tap 1, 2, 3… to tick individual steps, and ticking the last step automatically marks the whole routine done.',
      'Two-way sync between Inventory and Skincare: setting AM / PM / AM+PM and weekdays on an item in Inventory updates your Skincare routine & weekly rotation, and vice versa.',
      'Replaced Barcode in the Food floating menu with My recipes, and added sample Malaysian recipes (Nasi Goreng Kampung, Maggi Kari Telur, Sardin Masak Sambal, Roti Bakar & Telur).',
      'Double-clicking (or tapping the active tab on) the bottom navigation bar scrolls to the top, all popup sheets open from the top, Habits today uses a more compact layout, and the Skincare product picker shows all skincare & bath items.',
    ],
  },
  {
    version: '1.49',
    date: '2026-12-22',
    items: [
      'Redesigned the Meal and Receipt camera as a centered portrait 4:3 (3:4 vertical) viewfinder with the Photos, Shutter, and Camera controls placed outside below the frame.',
      'Yellow receipt contour and circular plate ring now only appear when a receipt or plate is actively detected in the live camera feed.',
    ],
  },
  {
    version: '1.48',
    date: '2026-12-22',
    items: [
      '4:3 live camera with real-time tracking overlays: yellow receipt polygon outline when scanning receipts, and a circular plate ring when scanning meals.',
      'Receipt scanner now includes a prominent Save receipt button at the bottom of the review sheet.',
      'Item photo studio now supports pasting a copied image or image link directly from your clipboard (Paste image button or Ctrl+V / Cmd+V).',
      'Added Current % left next to Uses per pack so partially used bottles (e.g. 80% full) accurately estimate remaining and full-pack uses.',
      'Skincare merges Your week, Day / Night / Bath & body, and your routine into one card: tap any day (Mon–Sun) to view or edit that day’s steps.',
    ],
  },
  {
    version: '1.47',
    date: '2026-12-21',
    items: [
      'Live Meal and Receipt camera now centers the shutter button and shows a sweeping scan beam, breathing viewfinder brackets, and pulsing target dots while you frame your shot.',
      'One-tap file picking: tapping Statement / PDF or Scan gallery in Money, or Gallery in Food, opens your phone’s file or photo picker immediately without an extra step.',
      'Removed the duplicate Receipt tab from the Home barcode scanner so receipt scanning lives cleanly in Money.',
      'Item editor automatically finds a clean online product photo when an item has no photo, and includes a Resize & Center on White Background studio.',
    ],
  },
  {
    version: '1.46',
    date: '2026-12-21',
    items: [
      'Hold-menu button across Home, Food, Me and Money: hold to fan out options, and your pick becomes the new default button. Removed the floating button on Today and Receipt from Food.',
      'In-app live camera for Meal and Receipt scanning: snap directly inside the sheet with one tap (no iOS Camera double-step).',
      'Money now includes a Bank Statement & Transaction Scanner (PDF, screenshot, or CSV) that reads 130.45- as Expense and 20.00+ as Income and skips already-logged transactions.',
      'Merged the Monthly Spend chart and Breakdown Donut into one card with a Months / By category / By shop switcher.',
      'Added a Bath & body tab in Skincare & Routine, a 3x photo grid when selecting inventory items, automatic Home photos on Food entries, a solid green 100% donut badge, and a compact Weight box.',
    ],
  },
  {
    version: '1.45',
    date: '2026-12-21',
    items: [
      'Added Anime.js scan and reveal animations across Receipt, Barcode, and Meal scanning.',
      'Receipt and Meal photo scans now show an animated viewfinder, sweeping laser beam, and recognition nodes over your photo while AI reads it.',
      'Barcode scanner animates a live laser line and snaps the viewfinder brackets green on detection.',
      'Scanned meal calories and macros (P / C / F) and receipt RM totals count up smoothly while parsed items stagger in.',
    ],
  },
  {
    version: '1.44',
    date: '2026-12-21',
    items: [
      'Inventory tiles now show a circular percentage donut to the left of the Used (✓) button, and clamp long names to 2 lines with “…” while keeping the weight visible.',
      'Horizontal filter strips across the app now scroll horizontally only (never vertically).',
      'Item page places the one-line nutrition summary on the same line as the item weight in the title header, and the Weight field automatically adds “g” when you type a number.',
      'Skincare routine steps and Habits now use a searchable inventory picker (type to search your inventory or tap the box icon to browse, matching recipe editing).',
      'Money week card centers the week label between the left/right arrows and places the % change on the same row as the weekly RM total.',
    ],
  },
  {
    version: '1.43',
    date: '2026-12-21',
    items: [
      'Skincare and Habits now connect directly to Inventory and Food: ticking a routine or linked habit deducts 1 use from stock (and logs to Food when enabled).',
      'Inventory tiles place the Used (✓) and Buy (🛒) icon buttons at the bottom of the product photo, and show a Red / Orange / Yellow percentage bar at the top.',
      'Inventory filters sit on three horizontal scrollable rows (with AM/PM shown only for All and Skincare), and items can be sorted by Percentage, Name, Expiring date or Drag order inside each category.',
      'Item page shows a single-line nutrition summary, keeps action buttons on one row, places item weight/size beside the name, and turns the floating scan button into a Pencil edit button.',
      'Item editor merges Tracking & portions, shows “Count uses” in the summary, searches Lotus’s & product databases for clean white-background photos, expands DD/MM/YY dates to DD/MM/YYYY, and locks background scrolling.',
      'Me Check-in shows a daily motivational quote, and both the Skincare week card and Money “This week” card have left/right arrows to view past weeks.',
    ],
  },
  {
    version: '1.42',
    date: '2026-12-20',
    items: [
      'Inventory cards now use a single tick (Used) and trolley (Buy) button.',
      'Date fields use a fast numeric DD/MM/YYYY input with automatic slashes and a Today button.',
      'Money rows align amounts in accounting format (RM left, value right), show Date · Payment · Shop/Location, and use Title Case.',
      'Item page now uses a Pencil icon for Edit, starts at the top, shows the latest 5 history items with a toggle, and lets you delete or reset history.',
      'Hold the Money + button to switch default between Scan from camera, Scan from gallery, and Add manually (+).',
    ],
  },
  {
    version: '1.41',
    date: '2026-12-20',
    items: [
      'One receipt screen everywhere. Scan from Money or Home and check Groceries, Meals and Other, then save once.',
      'Groceries on a receipt restock your inventory with the price and date you paid, and tick off your shopping list.',
      'The app asks once if a receipt name is your item, then remembers it.',
      'A receipt is saved as one spend with its lines inside. Discounts come off the items they belong to.',
      'Warns you if you scan the same receipt twice.',
      'Price history on each item: last price, cheapest shop and when the price went up.',
      'Meals show their price. Add a photo to a receipt meal later, or add a receipt to a meal you logged.',
    ],
  },
  {
    version: '1.40',
    date: '2026-12-20',
    items: ['Meal photos added on a receipt follow your Keep meal photos setting. When it is off, the photo is only used to work out the macros.'],
  },
  {
    version: '1.39',
    date: '2026-12-20',
    items: [
      'Add a photo of each meal on a scanned receipt, and its macros are worked out from the photo.',
      'New groceries on a receipt are marked New and can be added to your inventory in one go.',
      'Items missing details show Needs details, with an Incomplete filter and a button to fill in what is missing.',
      'Dates now use the iPhone\'s own wheel.',
    ],
  },
  {
    version: '1.38',
    date: '2026-12-20',
    items: [
      'Scan a receipt with food on it and log those lines as meals at the same time, with macros filled in for you.',
      'Press and hold the Money + button to scan a receipt straight away.',
      'Log a meal from the Photos app with the "Log to Rumah" Shortcut. Set it up in Settings, Log meals from Photos.',
      'Skip an item for the next shopping trip. It comes back on its own afterwards.',
      'Count uses of a product, like squeezes of a cleanser, to see how many are left and when to buy more.',
    ],
  },
  {
    version: '1.37',
    date: '2026-12-19',
    items: [
      'Adding a spend in Money opens straight away.',
      'Sheets in Me slide away when closed and can be dragged down.',
    ],
  },
  {
    version: '1.36',
    date: '2026-12-19',
    items: [
      'Dates and times use an iPhone-style wheel picker everywhere.',
      'Recipe photos sit on the left.',
      'Tap an ingredient unit to pick senduk, cup, g and more. The macros update to match.',
      'See your recipes as a grid or a list.',
      'Inventory grid tiles have Used and Buy buttons.',
      'Smoother, iPhone-style animations: sheets you can drag down, pages that slide, rows that fold away when deleted.',
      'Buttons look and feel the same everywhere.',
    ],
  },
  {
    version: '1.35',
    date: '2026-12-19',
    items: [
      'Page titles now sit on the same row as the sort, settings and profile buttons.',
      'Choose how nutrition is entered: per serving, for the whole pack or per 100 g. Set the default in Settings, along with your unit system.',
      'Build your own skincare routine with your own steps and products, with suggestions to start from.',
      'Workout has a new, more accurate muscle map with front and back views.',
    ],
  },
  {
    version: '1.34',
    date: '2026-12-19',
    items: [
      'Swipe right on any row to delete it, or swipe left to edit it. This now works the same everywhere.',
      'The price field takes up less room.',
      'My and Home spend show the payment method beside them.',
      'Searching the food library also finds what you have in your inventory.',
      'Foods without nutrition get suggested values you can check and keep.',
      'Spacing, text sizes and colours are more consistent across the app, and small buttons are easier to tap.',
    ],
  },
  {
    version: '1.33',
    date: '2026-12-19',
    items: [
      'Skincare and journal take up less room on Today.',
      'Swipe a food in a meal to edit or delete it.',
      'Each meal shows its name with the price beside it.',
      'Add a photo to a meal after you have logged it.',
      'The camera and photo buttons sit beside the meal title.',
      'Search online for any food in a meal, right beside it.',
      'Suggestions appear as you type a food.',
      'Log food straight from your inventory, and the stock goes down.',
      'Payment options show icons, and you can set a default payment.',
      'Tap a number field to select it, so what you type replaces the old number.',
    ],
  },
  {
    version: '1.31',
    date: '2026-12-19',
    items: [
      'A new look that matches iPhone: big titles that shrink into the top bar as you scroll.',
      'Lists, switches and sheets now look and work like the iPhone Settings app.',
      'Sheets have Cancel and Done at the top, where you expect them.',
      'Clearer text and colours in both light and dark mode.',
      'Buttons dim when you press them, instead of shrinking.',
    ],
  },
  {
    version: '1.29',
    date: '2026-12-19',
    items: [
      'Cleaner screens: fewer boxes and lines, and text lines up on the same edges.',
      'Nothing scrolls sideways any more. Filter chips wrap onto a second line instead.',
      'Number fields accept a comma or a dot, and open the number keypad.',
      'Tap the version in Settings to see what changed in each update.',
    ],
  },
  {
    version: '1.28',
    date: '2026-12-19',
    items: [
      'The item form has a photo header and shows nutrition for each portion.',
      'Prices always show two decimals, like RM 3.60.',
      'Long lists in Settings fold away until you open them.',
      'Today swaps the calories and water cards, and pairs skincare with the journal.',
      'Badges and the habit garden can be sorted.',
      'The meal builder lets you change units and portions.',
    ],
  },
  {
    version: '1.26',
    date: '2026-12-18',
    items: [
      'Dates and times use the iPhone pickers everywhere.',
      'The money sheet keeps its tabs in place when you switch between them.',
      'Portion names are filled in for you.',
      'The water card has a tidier layout, and Me shows your skincare week.',
    ],
  },
  {
    version: '1.25',
    date: '2026-12-18',
    items: [
      'Log a meal quickly from the meal builder.',
      'Me pairs the check-in with water, and skincare gets a week strip and a toner step.',
      'Bills use one sheet for adding and editing.',
      'Scan a receipt right inside the add sheet.',
      'Photos are made smaller before saving, so the app stays quick.',
    ],
  },
  {
    version: '1.24',
    date: '2026-12-18',
    items: [
      'New water and calories cards on Today.',
      'Drag inventory tiles into the order you like.',
      'Month bars are stacked by category.',
      'One add sheet for expenses, income and bills.',
      'Payment chips can be sorted, and a note is optional.',
      'Header buttons sit in the same place on every tab.',
    ],
  },
];

/** The newest version in the changelog. */
export const latestChangelogVersion = changelog[0]?.version ?? '';
