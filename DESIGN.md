# Rumah design system

Rumah is a household app for one iPhone: stock, shopping, to-dos, food, habits and money.
It should feel like a built-in iOS 18 app (Health, Reminders, Wallet), not a website:
grouped grey background, white inset grouped lists, system font, large titles, one system tint per tab.
Tokens live in `src/index.css` (`@theme`), Me helpers in `src/features/me/me.css`,
primitives in `src/components/ui.tsx` and `src/components/Layout.tsx` (and `src/features/me/ui/*`
for the Me tab). Use the primitives before writing new classes.

## Colour

iOS semantic colours, light / dark, always through tokens (no raw hex in components):

| Token | Light | Dark | iOS name, use |
|---|---|---|---|
| `bg` | #f2f2f7 | #000000 | systemGroupedBackground: the page |
| `surface` | #ffffff | #1c1c1e | secondarySystemGroupedBackground: groups, cards, sheets |
| `raised` | #ffffff | #2c2c2e | tertiary: things on top of a surface in dark mode |
| `muted` | 118 118 128 / 12% | / 24% | tertiarySystemFill: field tiles, segmented track, soft buttons. Translucent, never a solid layer |
| `sep` | 60 60 67 / 29% | 84 84 88 / 65% | separator: 0.5px hairlines between rows |
| `line` | #c6c6c8 | #38383a | opaqueSeparator: rare, chart grid lines |
| `bar` | 249 249 249 / 78% | 22 22 23 / 80% | blurred navigation bar and tab bar (`.ios-bar`) |

Text: `ink` (label), `ink-2` (secondaryLabel), `ink-3` (tertiaryLabel). `ink-2` and `ink-3` use the
"increase contrast" values so 13px text passes WCAG AA on `bg` and `surface`.

One tint per tab. `html[data-tab]` sets `--accent` and `--accent-soft`:
Today systemOrange, Home systemPink, Food systemCyan, Me systemPurple, Money systemGreen
(light uses the accessible variants so white text on a tint fill passes AA; dark uses the bright
accessible variants with black text on fills, so tint text on a soft fill also passes AA).
Tint marks what you can tap: header buttons, back links, plain-text buttons, the selected tab,
the round button, one primary action. Never two tints on one screen.
Semantic `ok`, `warn`, `danger` (each with `-soft`) carry meaning only. Switches use iOS green.
No gradients, glows or coloured shadows.

## Type

System font (SF Pro Text / Display). Big figures (kcal, RM totals, counts) use `font-rounded`
(SF Pro Rounded). Weights 400, 500, 600 only. Tailwind sizes are remapped to iOS text styles:

| iOS style | Size / line | Class | Use |
|---|---|---|---|
| Large title | 34 / 41, 600 | `PageHeader` | page title |
| Title 1 | 28 / 34 | `text-2xl` | hero number |
| Title 2 | 22 / 28, 600 | `text-xl`, `SectionTitle` | section title |
| Title 3 | 20 / 25 | `text-lg` | card figure |
| Headline / Body | 17 / 22 | `text-base` | row title, input value, buttons |
| Subhead | 15 / 20 | `text-sm` | chips, segmented, dense rows |
| Footnote | 13 / 18 | `text-[13px]` | field labels, group footers, meta |
| Caption | 12 / 16 | `text-xs` | chart axes, badges |

Inputs are at least 16px (iOS zooms otherwise). Tabular figures on `body`; money is `RM 12.50`.
Sentence case everywhere. No uppercase tracked labels, italic, emoji or exclamation marks.

## Spacing and radii

4px grid. Page inset 16px (`px-4`). Group and card padding 16px; list rows `px-4`.
12px between cards, 28px above a section title (`mt-7`), 8px between a title and its group.

| Thing | Radius |
|---|---|
| Segment, thumb, small inner | 7–8px (`rounded-lg`) |
| Controls: inputs, tiles, buttons sm/md | 10px (`rounded-xl`) |
| Inset grouped section, card, large button | 12px (`rounded-2xl`) |
| Sheet top corners | 14px (`rounded-t-3xl`) |
| Chips, avatars, round buttons, FAB | full |

## Structure

**Page header** (`PageHeader` in Layout, `MeHeader` wraps it): one sticky row, at least 52px tall.
The title sits on the same row as the header buttons: title on the left (28px semibold on tab pages,
22px on subpages, truncates), buttons on the right, both centred vertically. There is no separate
large-title row. Subpages pass `back={{ to, label }}`: a tint chevron sits before the title, labelled
"Back to <label>" for screen readers. Right side, in order: sync, page extras, sort, settings, profile
(tab pages pass `main`). An optional subtitle is 15px `ink-3` under the row. Once the page scrolls,
the bar turns into a blurred `ios-bar` with a hairline. Detail pages with their own header row (habit,
item) follow the same order: back, title, actions. Never repeat the round button's action in the header.

**Tab bar**: blurred `ios-bar`, hairline on top, 50px plus safe area, 24px icons, 11px labels.
The selected tab is tinted. **Round button** (FAB): 56px, tint, one per tab.

**Inset grouped list** (`Group` + `ListRow`): `bg-surface rounded-2xl`, rows at least 44px, title 17px
left, value 17px `ink-3` right, chevron `ink-3` 70%. Separators are 0.5px and start where the text
starts: `.ios-list` (and every `divide-y divide-line` list) draws them from `--sep-inset`
(16px by default; set `[--sep-inset:Npx]` on lists with a leading icon or thumbnail).
Group header 13px `ink-3` above, footer 13px `ink-3` below. No borders around groups.

**Sheet** (`Sheet`): slides up over a fading backdrop (see Motion), drag the grabber or nav bar down to
dismiss, 5px grabber, 14px top corners, nav bar with
Cancel (left, when there is a footer action) / centred 17px semibold title / Done (right, when there is no
footer), body `px-4`, optional footer with a hairline on top and a large filled button.

**Field tile** (money sheet, item form): `bg-muted rounded-xl px-4`, 13px `ink-3` label on top,
17px value below, no border. Tiles sit in a grid with 8px gaps or in one rounded group.

**Number fields** (`NumberInput`, `QtyInput`/`KcalInput`, or spread `decimalInputProps` /
`integerInputProps` / `selectOnFocusProps` from `@/lib/decimal`): text field with the decimal or numeric
keypad, comma or dot accepted, `enterKeyHint="done"`. Grey `bg-muted` tile; on focus it stays grey with
no tint ring or border, and the whole value is selected so typing replaces it.

**Segmented control** (`Segmented`, `HomeTabs`, `ViewToggle`): `bg-muted rounded-[9px] p-0.5`, 32px
segments `rounded-[7px]`, 15px. One thumb (`SegmentThumb`) slides under the selected segment:
`bg-surface` (dark `#636366`) with a soft shadow; the selected label is semibold, the rest 500.

**Switch** (`Switch`, me `Toggle`): 51×31, iOS green when on, `muted` when off, white 27px knob.

**Buttons** (`Button`, or `buttonClass(variant, size, className)` for links and labels): one system.
- Variants: `filled` (tint fill, white text: the one main action), `tinted` (default; `accent-soft` fill,
  tint text: secondary), `plain` (tint text only: tertiary), `destructive` (red text on a soft red fill).
- Sizes: `sm` 34px / 15px with a 44px hit area (`hit-44`), `md` 44px / 17px (default), `lg` 50px / 17px
  for the main action at the foot of a sheet. All `rounded-xl`, semibold, press scale 0.97.
- Old names still work: `primary` = filled, `tint`/`soft`/`outline` = tinted, `ghost` = plain,
  `danger` = destructive. Don't hand-roll `bg-accent rounded-2xl h-12` buttons. No outlined buttons.
- Exceptions: the money keypad keys, round icon buttons (`IconButton`) and full-width option rows. **Chips** (`Chip`): 32px, 15px / 500; off `bg-muted text-ink`, on tint fill.
Chip rows wrap, they never scroll sideways.

**Icons**: lucide, stroke 1.75. 20px in headers and rows, 16px in chips, 24px in the tab bar and FAB.

**Swipe actions** (`SwipeActions` from `@/components/SwipeActions`), the same on every list:
- Swipe **right** shows red **Delete** on the leading (left) edge; a long swipe right deletes at once.
- Swipe **left** shows grey **Edit** on the trailing (right) edge; extra actions sit just before Edit.
- Long press or right click opens the trailing side. Each action also has a hidden button that shows on
  keyboard focus. Only one row is open at a time; tapping elsewhere closes it.
- API: `<SwipeActions label onDelete onEdit leading? trailing? fullSwipeDelete?>`; extras are
  `{ label, icon?, tone: 'grey' | 'danger' | 'tint', onPress }`.
- Action fills: red `#d70015`, grey `#6c6c70` (dark `#636366`), so white labels pass 4.5:1.

## Motion

CSS only. Animate `transform` / `scale` / `opacity` only (the one exception is row height on insert and
delete). Use transitions, not keyframes, for anything the user can interrupt. Never `transition-all`,
never ease-in on an entrance, never `scale(0)`: things start at 0.96–0.98.

Tokens (`src/index.css` `@theme`):
- Curves: `--ease-ios` `cubic-bezier(0.32,0.72,0,1)` (sheets, pages, swipe), `--ease-out`
  `cubic-bezier(0.23,1,0.32,1)` (press, fades, thumbs), `--ease-move` (on-screen moves),
  `--ease-spring` (`linear()` spring, slight bounce, gesture release only).
- Durations: `--duration-press` 90ms, `--duration-fast` 160ms, `--duration-base` 240ms,
  `--duration-page` 320ms, `--duration-sheet` 360ms. Use them as `duration-(--duration-base)`.

Patterns:
- **Press**: buttons, `[role=button]` and `.press` scale to 0.97 and dim to 0.7 (icon buttons 0.92, chips
  0.96); release eases back on `--duration-fast`. Links and `.press-dim` rows only dim to 0.6.
- **Sheet**: panel slides up from 100% with `--ease-ios` over `--duration-sheet`, backdrop fades; closing
  plays it in reverse, then unmounts. Drag the grabber or nav bar: follows the finger with no transition,
  dismisses past 30% of its height or on a flick (over 0.5px/ms), otherwise springs back.
- **Pages**: pushing deeper slides in from the right (`page-push`), going back slides from the left
  (`page-pop`), switching tabs crossfades (`page-fade`).
- **Toasts** slide up and fade in, and slide down on the way out.
- **Lists**: new rows grow in (`row-in`), deleted swipe rows fold their height away (`row-out`) before the
  delete runs; swipe rows settle on `--ease-spring` after release.
- **Controls**: segmented thumbs slide, switch knobs ease, done checkmarks draw (`check-draw`, `dm-check`).
- **Reduced motion**: slides and scales become a short fade; everything else jumps to the end state.
  Only loading, listening and scanning states loop; decoration plays a few cycles and rests. No haptics.
- Questions before an action use `askConfirm` (a sheet), never the browser's `confirm()`.
- `--level-high/mid/low` colour the "how much is left" ring only. They are too light for text.
- A tab with nothing in it yet may show one Hairline drawing (`<Empty figure>`), in our own ink and
  surface colours. It moves only under the finger. Filtered or searched lists keep the plain icon.

## Rules

- **Fewer alignment lines.** At most three vertical edges per screen: the page inset (titles, groups),
  the content inset inside groups (row text), the right edge (values, chevrons).
  No bordered box inside a card; use `bg-muted` tiles or plain rows. Hairlines only between rows.
- **Nothing scrolls sideways.** `html`, `body`, `#root` and sheet bodies clip horizontal overflow.
  Flex children holding text get `min-w-0`; long names `truncate` or `break-words`.
  Check new screens at 375×812 and 390×844: `document.scrollingElement.scrollWidth - innerWidth === 0`.
- Zoom stays locked; inputs at least 16px. No text under 11px; use the iOS sizes (34, 28, 22, 20, 17, 15, 13, 12, 11).
- Touch targets at least 44×44. Controls drawn smaller (32px chips, small buttons, 40px icon buttons)
  get `hit-44`, which pads the hit area without changing the look.
- Colours come from tokens or the tab tint. Raw hex only for data palettes (spend categories, garden
  plants, charts) and the fixed iOS fills listed here (switch green, swipe fills, dark segment).
- Spacing stays on the 4px grid for padding (`p-4`, not `p-3.5`); 2px steps only inside small controls.
- Light and dark both ship. Check contrast in both.

## Releases

Each release adds an entry at the top of `src/lib/changelog.ts`
(`{ version, date, items }`, plain words a household member would use).
The version number (`1.<commit count>`) comes from `vite.config.ts` and bumps by itself
with every commit. The "What's new" sheet in Settings lists the entries and opens once
after an update.
