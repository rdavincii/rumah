# Rumah design system: Dot board

Rumah is a household app for one iPhone first, and a laptop second: stock, shopping, to-dos, meals, habits, skincare,
journal and money. The look is a dot matrix board. Near-black cards, white dots, one gold. Chosen by the owner on
25 December 2026 from three drawings. Dark comes first; light is the same board in daylight.

Tokens live in `src/index.css`. The dot parts are `src/lib/dots.ts` (maths) and `src/components/Dots.tsx` (drawing).
Other shared parts are in `src/components/ui.tsx`, `Layout.tsx`, `Chart.tsx`, `Shelf.tsx` and `src/features/me/ui/*`.
Use them before writing new classes.

## The one idea

Anything that is an amount is made of dots, and it changes a whole dot at a time. A figure, a stock level, a day of
calories, a month of spending, a growing plant and the loading sign are all drawn the same way.

| Dots | Meaning |
|---|---|
| `lit`: white (ink in light) | A level, a figure, anything normal |
| `hot`: gold | What matters now: today, the leading edge, running low, a goal reached |
| `danger`: red | Over a limit, out, expired |
| `lit-2`: grey | Plan or comparison behind the real thing, plant pots |
| `dot` | Not lit |

If everything is gold, nothing is. One gold thing per card is plenty.

## Parts

- `Figure`: a headline number. "RM 1,240" draws the number in dots and keeps "RM" as text. Sizes sm, md, lg, xl.
  Use it for the one number a card is about. Numbers in rows, labels and sentences stay as text.
- `CountFigure`: the same, counting to its new value. Screen readers hear only the final one.
- `DotAmount`: an amount field drawn in dots. The real input lies over it, unseen.
- `Gauge`: a level. `up` fills from the floor, `right` fills along. `live` follows a finger. `edge` turns the last dots
  gold. A little is never drawn as empty, and nearly full never as full (`litCount`).
- `PullGauge`: a big stock gauge you pull down to use some. In a scrolling page a small gauge needs a short press first.
- `ProgressBar`: one line of dots. `DotSpinner`: loading.
- `Bars`, `LineGraph`, `Readout`, `useScrub` (`Chart.tsx`): bars are dot columns, a line is thin gold over a field of
  dots. Put a finger anywhere on the plot and the readout above says what is there. Arrow keys work too.
- `ShapeGauge`: stock in the shape of the thing, on an 11 by 14 grid (`src/lib/shapes.ts`). A new shape is one drawing there,
  in one piece, readable at 60 px. `ItemPicture` shows the item's photo in dots when it is opened.
- `DotPhoto`: a photo in dots. `read` while waiting, `found` when the answer is there. Gold is only ever a place that was
  really found.
- `Flower`: a habit's plant. It grows with the streak and shows its colour once today is ticked.
- `.panel`: the card. One hairline edge, corner 18, no shadow. Never a panel inside a panel.
- A drawer opens under the row you tapped, inside the same panel: `drawer-in border-y border-sep -mx-3`.

## Colour

Always through tokens; no hex in components. `accent` as text is gold in dark and bronze in light, so it passes 4.5:1.
As a fill it is gold in both, with near-black text (`accent-ink`). `muted` is see-through, so a control looks right on any
card; never lay it over `line`, and use `muted-solid` for a row that slides over something. For a grid with hairlines, use `gap-px` over `bg-surface` and let the gaps be the lines.

Colour beyond gold is kept for things that need it: plants, the four skincare actives, member avatars, camera guides.
No gradients between hues, no glows, no coloured shadows.

## Type

Familjen Grotesk, one family. Weights 400, 500, 600. Sizes 12, 13, 15, 17, 20, 24, 30
(`text-xs`, `text-[13px]`, `text-sm`, `text-base`, `text-lg`, `text-xl`, `text-2xl`). Inputs are 16px or more, or iOS
zooms in. Figures are tabular. Sentence case, no spaced capitals, no italics, no emoji, no middle dots between facts:
write "8:15 AM, 1 serving".

## Layout

- Phone: page inset 16, floating menu at the foot with Today, Kitchen, Add, Me, Money. Kitchen holds Stock, List, Meals.
- 768 and wider: side menu with Add and Find; `/` opens Find. 1024 and wider: pages in two columns (`useWide` in `src/lib/useMedia.ts`).
- The page colour is also written in `index.html`, `src/lib/theme.ts` and `vite.config.ts` (status bar, splash). Change all four together.
- Corners: 8 small, 12 controls, 18 cards, 24 sheets and the floating menu. 4px grid.
- Nothing scrolls sideways. Flex children with text get `min-w-0`.
- Tap targets 44 px. Anything drawn smaller gets `hit-44`.
- Page header: back button, title, actions, profile. Solid once the page scrolls under it.

## Touch

- Tapping opens in place where it can; a sheet is for a form, a page is for history.
- Swipe right deletes, swipe left edits. Everything a swipe does also has a button.
- Every tap that changes data shows a message with Undo. Deleting for good asks first with `askConfirm`.
- Never use the browser's `alert`, `confirm` or `prompt`.
- One `SwitchTrack` for every switch: gold with a dark knob when on.

## Motion

CSS only. Animate `transform`, `opacity` and `clip-path`; the one exception is a deleted row folding away. Tokens:
`--duration-press`, `-fast`, `-base`, `-page`, `-sheet`, `-fill`; `--ease-ios`, `--ease-out`, `--ease-spring`.
Gauges light up once when they appear, a row at a time (`--n` steps, so no dot is ever cut in half).
With reduced motion, slides become a short fade and everything else is simply there. Only loading, listening and
scanning repeat, and the line in `DotAmount` that shows where typing goes on.

## Sound

Soft and short, never a melody. One place listens (`startSfx` in `src/lib/sfx.ts`); a control needs code only when it means
more than a click: `data-sfx="tick"` or `play('water')`. One moment, one sound. Always with something to see as well, never
sound alone. Nothing is louder than a tick except a finished scan and an error.

## Before a release

- 375, 390, 768 and 1280 wide, dark and light, and reduced motion.
- `node ~/.claude/skills/hallmark/scripts/sloplint.mjs <files> --scope app`. Known and accepted: it does not see `.dark`
  as a token block, it reads `#000` in masks as a colour, "Unlock" is about the journal's passcode, and `.row-out` folds
  a deleted row's height.
- Add an entry at the top of `src/lib/changelog.ts` in plain words. The version is `1.<commit count>`.
