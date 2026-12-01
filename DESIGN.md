---
name: Passbook
description: Banknote Security Print personal finance for cards, pay-later plans, loans, savings and gold
colors:
  note-green: "#1A6B57"
  note-green-soft: "#DCEDE6"
  note-field: "#1A6B57"
  note-ink: "#FFFFFF"
  note-ink-muted: "#CFE6DC"
  note-line: "rgba(255,255,255,0.22)"
  card-violet: "#6A3EA1"
  card-violet-soft: "#EEE6F8"
  paylater-petrol: "#17708F"
  paylater-petrol-soft: "#DDEFF5"
  loan-sienna: "#AD4D24"
  loan-sienna-soft: "#F8E6DC"
  savings-blue: "#2C4FA6"
  savings-blue-soft: "#E2E9FA"
  gold-ochre: "#8C6210"
  gold-ochre-soft: "#F5ECD3"
  fund-blue: "#2F6FBF"
  fund-blue-soft: "#E0EBF8"
  property-olive: "#5B6820"
  property-olive-soft: "#ECEFD8"
  income-green: "#17784A"
  income-green-soft: "#DDF1E5"
  due-red: "#BF3129"
  due-red-soft: "#FBE4E1"
  warn-amber: "#9A5A0B"
  warn-amber-soft: "#F8EBD3"
  note-art-card: "#4E2D80"
  note-art-paylater: "#0F5670"
  note-art-loan: "#86391A"
  note-art-savings: "#1F3C86"
  note-art-gold: "#6E4C0C"
  note-art-tint: "#14574A"
  security-paper: "#F1F4F0"
  surface: "#FFFFFF"
  surface-alt: "#F7F9F6"
  well: "#E6ECE6"
  separator: "#E1E7E1"
  border: "#D5DDD5"
  ink: "#13211D"
  ink-secondary: "#46564F"
  ink-tertiary: "#5E6E68"
  overlay: "rgba(10,20,16,0.45)"
typography:
  display:
    fontFamily: "System (SF Pro on iOS, Roboto on Android, system-ui on web)"
    fontSize: "44px"
    fontWeight: 700
    letterSpacing: "-1.2px"
    fontFeature: "tnum"
  title1:
    fontFamily: "System"
    fontSize: "28px"
    fontWeight: 700
    letterSpacing: "-0.5px"
  title2:
    fontFamily: "System"
    fontSize: "22px"
    fontWeight: 700
    letterSpacing: "-0.3px"
  title3:
    fontFamily: "System"
    fontSize: "18px"
    fontWeight: 600
    letterSpacing: "-0.2px"
  body:
    fontFamily: "System"
    fontSize: "16px"
    fontWeight: 400
  body-strong:
    fontFamily: "System"
    fontSize: "16px"
    fontWeight: 600
  callout:
    fontFamily: "System"
    fontSize: "15px"
    fontWeight: 500
  subhead:
    fontFamily: "System"
    fontSize: "14px"
    fontWeight: 400
  footnote:
    fontFamily: "System"
    fontSize: "13px"
    fontWeight: 400
  caption:
    fontFamily: "System"
    fontSize: "12px"
    fontWeight: 500
rounded:
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "22px"
  pill: "999px"
spacing:
  xxs: "4px"
  xs: "8px"
  sm: "12px"
  md: "16px"
  lg: "20px"
  xl: "28px"
  xxl: "40px"
components:
  button-primary:
    backgroundColor: "{colors.note-green}"
    textColor: "{colors.note-ink}"
    rounded: "{rounded.md}"
    padding: "0 18px"
    height: "46px"
  button-secondary:
    backgroundColor: "{colors.note-green-soft}"
    textColor: "{colors.note-green}"
    rounded: "{rounded.md}"
    padding: "0 18px"
    height: "46px"
  button-danger:
    backgroundColor: "{colors.due-red}"
    textColor: "{colors.note-ink}"
    rounded: "{rounded.md}"
    padding: "0 18px"
    height: "46px"
  button-sm:
    rounded: "10px"
    padding: "0 12px"
    height: "40px"
  icon-button:
    backgroundColor: "{colors.note-green}"
    textColor: "{colors.note-ink}"
    rounded: "{rounded.pill}"
    size: "40px"
  note-hero:
    backgroundColor: "{colors.note-field}"
    textColor: "{colors.note-ink}"
    typography: "{typography.display}"
    rounded: "{rounded.xl}"
    padding: "20px"
  card:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.lg}"
    padding: "16px"
  row:
    textColor: "{colors.ink}"
    typography: "{typography.body-strong}"
    padding: "12px 16px"
    height: "64px"
  kind-tile:
    backgroundColor: "{colors.card-violet-soft}"
    textColor: "{colors.card-violet}"
    rounded: "12px"
    size: "40px"
  pill:
    backgroundColor: "{colors.loan-sienna-soft}"
    textColor: "{colors.loan-sienna}"
    typography: "{typography.caption}"
    rounded: "{rounded.pill}"
    padding: "3px 9px"
  chip-filter:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink-secondary}"
    typography: "{typography.subhead}"
    rounded: "{rounded.pill}"
    padding: "0 14px"
    height: "44px"
  chip-filter-selected:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.security-paper}"
  choice-chip:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    padding: "8px 14px"
    height: "44px"
  choice-chip-selected:
    backgroundColor: "{colors.note-green-soft}"
    textColor: "{colors.note-green}"
  segmented:
    backgroundColor: "{colors.well}"
    rounded: "{rounded.md}"
    padding: "3px"
    height: "46px"
  segmented-selected:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "9px"
  field:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
    padding: "12px 14px"
    height: "48px"
---

# Design System: Passbook

## Overview

**Creative North Star: "Banknote Security Print"**

Money that looks like money. Each kind of money wears its own note colour, the way Egyptian pound notes are told apart at a glance, and every screen's one headline figure is printed on a tinted note field with fine-line guilloche behind it. Everything else is calm security paper: a cool green-grey ground, white grouped surfaces with hairline separators, and ink in three steps.

Density is moderate and list-led. A screen opens on its note field, then reads as titled sections of flat cards made of rows, each row led by a small denomination tile. On phones the app is a single column under a large title with a bottom tab bar; from 768pt wide a sidebar takes over navigation and the content splits into two areas or a measured grid. Light and Dark both follow the system and are built from the same palette roles.

The system refuses the dark-navy fintech dashboard and the warm cream paper look it replaced: no cream grounds, no pure black, no perforations or boarding-pass motifs, no neon charts.

**Key Characteristics:**
- Denomination hues are data colour: violet cards, petrol-blue pay-later, sienna loans, blue savings, ochre gold, green income, red due.
- One note field per screen, carrying the screen's headline figure at display size with tabular numerals.
- Guilloche rosette line work only behind that headline figure.
- Flat white cards on security-paper ground, separated by 1px hairlines rather than shadow.
- Platform-native controls: system type, Ionicons, native tab bar and alerts, modal sheet for new entries.

## Colors

A cool security-paper ground with one note green for action and identity, and a fixed set of denomination hues that only ever mean a kind of money.

### Primary
- **Note Green** (`note-green`): the tint. Primary buttons, the icon button, selected nav item text and icon, selected choice chips, links, refresh spinner, text selection. Its soft partner (`note-green-soft`) fills secondary buttons and the selected sidebar item. In Dark it lifts to a lighter mint so it reads on the dark ground, and solid fills then carry dark ink.
- **Note Field** (`note-field`): the ground of the Home and Cash/Income note heroes and the sidebar brand mark. In Dark it deepens to a forest green under near-white note ink.

### Secondary: the denominations
- **Card Violet** (`card-violet`): credit card bills, card payment plans, card limit meters.
- **Pay-later Petrol** (`paylater-petrol`): ValU, Sympl, Souhoola, Contact and every pay-later plan.
- **Loan Sienna** (`loan-sienna`): personal and auto loans.
- **Savings Blue** (`savings-blue`): certificates; **Fund Blue** (`fund-blue`) for funds; **Property Olive** (`property-olive`) for property.
- **Gold Ochre** (`gold-ochre`): gold holdings and prices.

Each has a `-soft` partner used as the tile, pill and wash behind that hue. The fixed **note art** hues (`note-art-card`, `note-art-paylater`, `note-art-loan`, `note-art-savings`, `note-art-gold`, `note-art-tint`) are the deeper, scheme-independent versions used for a section's note field (Cards, Plans, Savings) and for credit card faces, always under white ink.

### Tertiary: status
- **Income Green** (`income-green`): money coming in, assets, "Mark received".
- **Due Red** (`due-red`): money owed, late or due within three days, destructive buttons.
- **Warn Amber** (`warn-amber`): caution states that are not yet due.

### Neutral
- **Security Paper** (`security-paper`): the app ground in Light; a deep green-black in Dark. Never cream, never pure black.
- **Surface** (`surface`) and **Surface Alt** (`surface-alt`): cards, tab bar, fields; the sidebar sits on Surface Alt.
- **Well** (`well`): meter tracks, segmented control trough, pressed rows, neutral tile fill.
- **Separator** (`separator`) and **Border** (`border`): row hairlines and card outlines; field and chip strokes.
- **Ink** (`ink`), **Ink Secondary** (`ink-secondary`), **Ink Tertiary** (`ink-tertiary`): titles and figures; labels and nav; subtitles, captions, placeholders.
- **Note Ink** (`note-ink`), **Note Ink Muted** (`note-ink-muted`), **Note Line** (`note-line`): text, labels and line work printed on a note field.

### Named Rules
**The Denomination Rule.** Every kind of money has exactly one hue, and that hue appears wherever the money does: its row tile, its pill, its meter, its legend dot, its chart segment and its section's note field. A denomination hue never decorates anything that is not that kind of money, and the tint never stands in for one.

**The Palette Tokens Rule.** Light and Dark are two values of the same named roles. Screens read colour only through the active palette (`usePalette`, `useThemedStyles`, `kindColors`) or the fixed note-art hues; no screen hard-codes a hex for a role the palette already names.

## Typography

**Display Font:** Platform system face (SF Pro on iOS, Roboto on Android, system-ui on web)
**Body Font:** same
**Label/Mono Font:** system monospace only for backup codes in Settings

**Character:** Native and quiet so the figures carry the screen. Weight and size do the hierarchy; letter-spacing tightens only on the large sizes.

### Hierarchy
- **Display** (700, 44px, -1.2px; 36px under 360pt wide, stepped down by string length to a 26px floor): the note field's headline figure only.
- **Title 1** (700, 28px, -0.5px): screen header titles; the large secondary figure in a card (net worth).
- **Title 2** (700, 22px, -0.3px): section titles; figures on credit card faces.
- **Title 3** (600, 18px, -0.2px): note stats and detail stats; brand name.
- **Body / Body Strong** (400 / 600, 16px): field text; row titles and row amounts; button labels.
- **Callout** (500, 15px): note field label, sidebar nav items, "Show all".
- **Subhead** (400, 14px): chip and segment labels, legend values, empty-state body.
- **Footnote** (400, 13px): section detail lines, row subtitles, stat labels, field labels at 600.
- **Caption** (500, 12px): pills, note badges, secondary amounts, hints. The floor; the tab bar label is the one 11px exception.

### Named Rules
**The Tabular Figures Rule.** Every amount, count, percentage and date in a row subtitle uses tabular numerals (`tabular`), so columns of money align and figures do not jitter when they update.

**The Plain Words Rule.** Labels are sentence case and plain language ("Left to spend this month", "Bills due", "Mark paid", "What you're worth"). No uppercase tracking, no banking or developer jargon in any visible string.

**The No Kicker Rule.** A section is introduced by its Title 2 and an optional footnote detail line beneath it. No small uppercase or tracked eyebrow label above a title or a figure.

## Layout

The content column is centred with a 1120pt maximum, inset by a gutter that grows with the window: 14pt under 360pt wide, 16pt on phones, 24pt with the sidebar, 32pt from 1100pt. Screens stack their blocks with a 28pt gap; inside a section, 12pt separates the title from its card.

From 768pt wide a 248pt sidebar on Surface Alt replaces the bottom tab bar. It holds the brand mark, one full-width "Add entry" button, the five destinations, and the space switcher pinned to the bottom. Below 768pt the native tab bar returns, and the header carries the space pill and a single round add button.

Two layout primitives size themselves from the width they actually receive, never from the window:
- **Split** places two areas side by side (20pt gap, optional ratio such as 1.1 : 1) once its own width fits two minimums plus the gap, and stacks them with a 28pt gap otherwise.
- **Grid** chooses a column count so every column stays at least its minimum (screens use 340pt, up to 3 columns) and divides the measured width exactly.

Spacing follows a 4-based scale: 4, 8, 12, 16, 20, 28, 40.

### Named Rules
**The Measured Grid Rule.** Columns are computed from the measured container width (`onLayout`), so a sidebar or a Split can never squeeze a multi-column layout into overflow. Never pick a column count from the window width.

**The One Add Rule.** Each screen context has one primary add action: the sidebar button on wide screens, the header icon button on phones, or a small "Add" in a section header where the section owns its own kind of entry.

## Elevation & Depth

Flat by default. Depth comes from tone (white surface on security paper, Well troughs, the saturated note field) and 1px hairlines, not shadow. Headers and the tab bar carry no shadow. Two small exceptions ship: the selected segment of a segmented control lifts slightly off its trough, and the custom bottom sheet on Savings carries a soft drop shadow.

### Shadow Vocabulary
- **Segment lift** (`shadowOpacity 0.08, radius 4, offset 0/1`, Android elevation 1): selected segment only.
- **Sheet** (`shadowOffset 0/8, radius 20, opacity 0.1 Light / 0.4 Dark`, Android elevation 6): floating sheets above an overlay.

### Named Rules
**The Flat Card Rule.** Cards never cast a shadow and never nest. A card holds rows, stats or a chart directly; if content needs grouping inside a card, use a hairline divider or a Well-tinted block, never another bordered card.

## Shapes

Soft, consistent rounding that grows with the size of the surface: 8 for small controls, 12 for buttons, fields and choice chips, 16 for cards and credit card faces, 22 for the note field, full pill for filter chips, pills, badges and the space switcher. Tiles round at 30% of their size. Meters and stack bars are fully rounded and drawn on a Well track; stack bar segments are separated by a 2pt gap. Borders are 1px hairlines, 1.5px on choice chips.

The guilloche rosette is the one ornamental form: four concentric rings and two sets of six rotated ellipses in 0.35-unit strokes, 300pt square, bleeding off the top-right corner of the note field in Note Line colour.

## Components

### Buttons
Solid and confident, never outlined.
- **Shape:** gently rounded (12px; 10px at small size).
- **Primary:** Note Green fill, white label (dark ink in Dark), 46pt tall, 18pt side padding, optional 19pt leading icon. `color` overrides the fill for kind-specific actions.
- **Secondary:** Note Green Soft fill with Note Green label.
- **Danger / Income:** Due Red or Income Green fill.
- **Plain:** transparent, tint label.
- **Sizes:** small 40pt (14px label), medium 46pt, large 52pt.
- **States:** pressed drops to 75% opacity; disabled to 45%; loading swaps the icon for a spinner and disables the press.
- **Icon button:** 40pt circle, tint fill or plain, 22pt icon.

### Chips
- **Filter chips:** horizontally scrolling pills, 44pt tall, bleeding to the screen edge. Unselected: Surface with Border stroke and Ink Secondary label; selected: inverted to Ink fill with ground-coloured label. An optional tabular count follows the label.
- **Choice chips:** wrapping 12px-rounded pickers for category, account and provider. Unselected: Surface with Border; selected: Note Green Soft fill, 1.5px Note Green stroke and label.
- **Pills:** non-interactive status in a kind's soft wash and hue, caption weight 600.

### Cards / Containers
- **Corner Style:** 16px.
- **Background:** Surface on the security-paper ground.
- **Shadow Strategy:** none; see the Flat Card Rule.
- **Border:** 1px Separator.
- **Internal Padding:** 16pt, or none when the card holds rows that carry their own padding.

### Rows
The list unit. Leading kind tile, a title (Body Strong, up to two lines) with a tabular footnote subtitle, and a trailing tabular amount with an optional caption beneath or an inline small button. At least 64pt tall, 16pt side padding, hairline between rows. Tappable rows add a chevron and a Well pressed state.

### Kind Tile
A 40pt rounded square in the kind's soft wash with its icon at half size in the kind's hue. It is how a row says what kind of money it is.

### Inputs / Fields
- **Style:** Surface fill, 1px Border stroke, 12px radius, 48pt minimum height, Body text; footnote label at 600 above, caption hint below.
- **Focus:** native caret and selection in Note Green.

### Segmented Control
A Well trough (12px radius, 3pt inset) holding equal segments; the selected segment is Surface with a slight lift and a 600 label.

### Navigation
- **Phone:** native bottom tab bar on Surface with a Separator top hairline; tint for active, Ink Tertiary for inactive; filled icon when active. The header sits on the ground with no shadow, a left-aligned Title 1, the space pill and the add icon button.
- **Wide:** 248pt sidebar; nav items 44pt tall with 12px radius, selected item on Note Green Soft with tint icon and label.
- **New entry:** a native modal sheet with "Cancel" on iOS and a close icon elsewhere.

### Note Hero (signature)
The screen's one headline figure. A 22px-rounded field in Note Field green (or a section's note-art hue) with 20pt padding and the guilloche rosette top-right. A callout label and an optional translucent-white note badge share the top row; the figure follows at display size in Note Ink with tabular numerals, held to one line by stepping the size down for long amounts. A stat row of up to three Note Stats sits under a Note Line hairline.

### Credit Card Face
On Cards & Cash, each credit card is drawn as a 168pt-tall face in the card note-art violet, 16px radius, white ink: card name and badge on top, masked number and remaining amount at the foot. Card faces carry no guilloche.

### Meter and Stack Bar
Progress drawn to true length: a meter's track can be scaled by the plan's term against the longest on screen, so a 24-month plan draws twice as long as a 12-month one. Stack bars split one total into kind-coloured segments (card, pay-later, loan; or assets against debts).

## Do's and Don'ts

### Do:
- **Do** colour every piece of money by its kind through `kindColors`: violet cards, petrol-blue pay-later, sienna loans, blue savings, blue funds, olive property, ochre gold, green income, red due.
- **Do** give each screen exactly one Note Hero for its headline figure, and keep the guilloche behind that figure only.
- **Do** lead every money row with a Kind Tile.
- **Do** set every figure in tabular numerals and every label in sentence case plain language.
- **Do** build both schemes from palette roles; test every new surface in Light and Dark.
- **Do** keep touch targets at least 44pt on iOS and 48dp on Android, using `hitSlop` to extend visually smaller controls (small buttons 40pt + 4, icon buttons 40pt + 6, the space pill 36pt + 6).
- **Do** size columns with Grid and Split from the measured width.

### Don't:
- **Don't** mark a kind of money with a coloured side bar or left border stripe; the leading tile is the marker.
- **Don't** put a second note field, or a guilloche, anywhere else on a screen; no rosettes on cards, sheets, empty states or credit card faces.
- **Don't** nest a card inside a card.
- **Don't** add eyebrow kickers: no small uppercase tracked label above a title or figure.
- **Don't** hard-code hex values for roles the palette already names, and don't use cream grounds or pure black.
- **Don't** use a denomination hue for decoration, emphasis or branding; Note Green is the only non-data accent.
- **Don't** choose column counts from the window width.
