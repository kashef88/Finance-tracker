---
version: 1
slug: "app-tabs-index-tsx"
primary_target: "app/(tabs)/index.tsx"
related_targets: ["app/(tabs)/_layout.tsx","app/(tabs)/accounts.tsx","app/(tabs)/installments.tsx","app/(tabs)/investments.tsx","app/(tabs)/settings.tsx","app/modal.tsx","app/_layout.tsx"]
---

# Surface Brief: Banknote Security Print app shell

## Scope & Mode
- Surface: the whole app shell and all screens (Home, Cards & Cash, Plans, Savings & Gold, Settings, New Entry sheet, root/lock).
- Mode: operate. Ships to iPhone, Android, iPad, desktop web. Light and Dark follow the system.

## Audience & Task
- Egyptian individuals and families tracking salary, cards, pay-later apps (ValU, Sympl, Souhoola, Contact), loans, certificates and gold, in plain language. Task: know what is left to spend, what is due next, mark it paid.

## Constraints
- Every user-reported layout error fixed: nothing clipped or truncated that matters, no broken grids on tablet, one primary Add action per screen context.
- Native controls and tab bar on phone; sidebar on wide screens.

## Direction contract

THESIS: Money that looks like money. Each kind of obligation wears its own Egyptian-pound-note colour, and each screen's one headline figure sits on a tinted note field with fine-line security print; refuses both the dark-navy fintech dashboard and the warm-paper boarding-pass look it replaces.

OWN-WORLD: Cool security-paper ground (light #F3F5F1 / dark #0F1714), white and deep-green surfaces, note-green tint #1F6F5C. Denomination hues as data colour: cards violet, pay-later petrol blue, loans sienna, savings blue, gold ochre; income green, due red. Guilloche rosette line work only behind the headline figure. Leading denomination tile on every row, never a side bar.

STORY: The user opens Home, reads Left to Spend on the note field, sees what is due next with one Mark Paid tap, then drills into cards, plans or savings, each led by its own note.

FIRST VIEWPORT: Large title with space switcher and one Add button; the green note field with Left to Spend at display size and income / bills due / spent beneath; Coming Up list starts above the fold. On wide screens a sidebar plus two columns.

FORM: Pick card (Banknote Security Print), position 1 of 7 on the grounded list; seed:777c9d03ef0cae2a.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance.
