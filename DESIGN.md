# Rumah design system

Rumah is a household app for one iPhone: stock, shopping, to-dos, food, habits and money.
The look is iOS grouped lists: grey page, white cards, system font, one colour per tab.
Tokens live in `src/index.css` (`@theme`), Me helpers in `src/features/me/me.css`,
primitives in `src/components/ui.tsx` (and `src/features/me/ui/*` for the Me tab).
Use the primitives before writing new classes.

## Colour

Neutral ramp (light / dark), always through tokens, never raw hex in components:

| Token | Light | Dark | Use |
|---|---|---|---|
| `bg` | #f2f2f7 | #000000 | page |
| `surface` | #ffffff | #1c1c1e | cards, sheets |
| `muted` | #e9e9ee | #2c2c2e | field tiles, segmented track, soft buttons |
| `line` | #e0e0e5 | #38383a | hairlines between list rows |

Three text roles: `ink` (primary), `ink-2` (secondary, labels), `ink-3` (muted, meta and hints).
No other greys and no opacity tricks on text.

One accent per tab. `html[data-tab]` sets `--accent` and `--accent-soft`, so `bg-accent`,
`text-accent` and `bg-accent-soft` follow the tab you are on:
Today orange, Home magenta, Food cyan, Me purple, Money green.
Use the accent rarely: the round button, the selected chip or segment, a primary action,
one key number. Never two accents on one screen; never a tab colour outside its tab
(except the bottom tab bar).

Semantic: `ok` (good change, paid), `warn` (low, soon), `danger` (out, delete, over budget),
each with a `-soft` background. Meaning only, never decoration.
No gradients between hues, no glows, no coloured shadows.

## Type

System font (SF Pro). Weights 400, 500 and 600 only. Hierarchy from size and colour.

| Role | Size / weight |
|---|---|
| Page title | 34px / 600, `PageHeader` |
| Section title | 20px / 600, `SectionTitle` |
| Sheet title | 17px / 600 |
| Body, row title, input value | 16px (15px allowed in dense rows) / 400–500 |
| Secondary line, buttons | 13–14px / 400–500 |
| Field label, meta, group label | 12–13px / 500, `ink-3` |

Every input, select and textarea is at least 16px (iOS zooms otherwise).
Numbers use tabular figures (set on `body`); money is `RM 12.50`, always two decimals.
Sentence case everywhere. No uppercase tracked labels, no italic, no emoji,
no exclamation marks, no trailing full stop on labels and buttons.

## Spacing

4px grid: 4, 8, 12, 16, 20, 24, 32. No one-off values like `mt-[13px]`.

- Page inset 16px (`px-4` on `<main>`). Cards fill the page width.
- Card padding 16px (`p-4`). List rows inside cards use `px-4`.
- Gap between cards 12px; between sections 24px (`mt-6`).
- A heading sits 8–12px above its own content and 24px below the section before it.

## Fewer alignment lines

Each screen uses at most three vertical edges:

1. the page inset (16px): page title, section titles, group labels, cards;
2. the content inset inside cards (16px more): row icons, labels, values;
3. the right edge of the content inset: numbers, chevrons and trailing buttons.

Rules that keep it that way:
- Section and group labels sit on the page inset. No `px-1` nudges.
- No bordered box inside a card. Inside a card use `bg-muted` tiles or plain rows.
- Hairlines (`divide-y divide-line`) only between list rows, never around a lone box.
- Icons in a column share one box width, so labels after them start on one line.
- Numbers align right in one column (`text-right tabular-nums`, `shrink-0`).

## Radii

Nested radius = outer minus the padding between them, never below 4.

| Thing | Radius |
|---|---|
| Small inner (segment, pill picker, thumb) | 8px `rounded-lg` |
| Controls: inputs, buttons, tiles, segmented track | 12px `rounded-xl` |
| Cards | 16px `rounded-2xl` |
| Sheets | 20px top corners |
| Chips, avatars, round icon buttons, FAB | full |

## Components

**Card** (`Card`): `bg-surface rounded-2xl` plus a 4–6% ring. Padding 16px. No shadow.

**Sheet** (`Sheet`): bottom sheet, grabber, 17px title with a round close button,
content `px-5`, optional sticky footer with a hairline on top. `tall` keeps a fixed height
when tabs inside change.

**Field tile** (the money sheet and item form): `bg-muted rounded-xl px-4`, 52px tall,
12px `ink-3` label on top, 16px value below, no border. Tiles sit in a grid with 8px gaps,
or edge to edge in one rounded group. Prefer tiles over bordered inputs inside sheets.

**Inputs** (`Input`, `Select`, `NumberInput`): 44px tall, `rounded-xl`, 16px text,
`bg-bg` with a hairline border. Used on the page, not inside tiles.
`NumberInput` is a text field with `inputMode` (decimal keypad), accepts "3,60" or "3.60";
`money` settles to two decimals on blur.

**Segmented control** (`Segmented`, `HomeTabs`): `bg-muted rounded-xl p-1` track,
36px segments, `rounded-lg`, 13px / 500. Selected: `bg-surface text-ink shadow-sm`.
Labels must fit: three or four short words at 375px.

**Chips** (`Chip`): 36px, full radius, 13px / 500. Off: `bg-muted text-ink-2`.
On: `bg-accent text-accent-ink`. Chip rows wrap (`flex flex-wrap gap-2`); they never
scroll sideways. Use `ChipRow` from `ui.tsx`.

**List rows**: at least 44px tall, `px-4`, `py-3` for two-line rows, hairline between rows.
Leading icon box 32–40px, title 15–16px, meta 13px `ink-3` truncated on one line,
trailing value or chevron on the right edge.

**Buttons** (`Button`): `rounded-xl`, heights 36 / 40 / 48. `primary` = accent fill (one per
view), `tint` = accent soft, `soft` = muted, `ghost` = text only, `danger` = danger soft.
No outlined buttons anywhere (`outline` is kept for old call sites and renders as `soft`).

**Page header** (`PageHeader`): 34px title left, buttons right in this order:
page extras, sort, settings, profile. Tab pages pass `main` so settings and profile never move.
Never repeat the round button's action in the header.

**Round button** (FAB): 56px, accent, bottom right above the tab bar. One per tab.

**Icons**: lucide only. 20px in headers and rows, 16px inside chips and buttons,
24px in the tab bar and FAB; stroke 2 (the lucide default). Icons take the text colour
of their role; the accent only on the selected state.

## Motion

One curve: `cubic-bezier(0.32, 0.72, 0, 1)` for sheets and pops, `ease-out` for fades.
Durations: 120ms feedback, 150–220ms fades, 320ms sheets.
Press = `active:scale-[0.97]`. Transition named properties only (`transition-colors`,
`transition-[transform,opacity]`), never `transition-all`, never width/height/top/left.
No looping motion except a spinner while something loads. `prefers-reduced-motion`
jumps straight to the end state.

## Layout safety

- Nothing scrolls sideways. `html`, `body` and `#root` clip horizontal overflow.
- Every flex child that holds text gets `min-w-0`; long names `truncate` or `break-words`.
- Fixed widths only for icons and numbers; text columns are `flex-1 min-w-0`.
- Check new screens at 375×812 and 390×844 with
  `document.scrollingElement.scrollWidth - innerWidth === 0`.

## Releases

Each release adds an entry at the top of `src/lib/changelog.ts`
(`{ version, date, items }`, plain words a household member would use).
The version number (`1.<commit count>`) comes from `vite.config.ts` and bumps by itself
with every commit. The "What's new" sheet in Settings lists the entries and opens once
after an update.
