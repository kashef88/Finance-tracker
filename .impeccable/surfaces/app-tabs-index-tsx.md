---
version: 1
slug: "app-tabs-index-tsx"
primary_target: "app/(tabs)/index.tsx"
related_targets: ["app/(tabs)/_layout.tsx","app/(tabs)/accounts.tsx","app/(tabs)/installments.tsx","app/(tabs)/investments.tsx","app/(tabs)/settings.tsx","app/modal.tsx","app/_layout.tsx"]
---

# Surface Brief: Transit Timetable app shell

## Scope & Mode
- Surface: the whole app shell and all 5 tabs (Home, Cards & Cash, Plans, Savings & Gold, Settings, New Entry sheet, root/lock).
- Mode: operate. Ships to iPhone, Android, iPad, and PWA web. Light and Dark follow the system.

## Audience & Task
- Egyptian individuals and families tracking salary, credit cards, pay-later apps (ValU, Sympl, Souhoola, Contact), loans, certificates, and gold in plain language. Task: know safe-to-spend and next bills due in 3 seconds, mark paid, and edit any entry effortlessly.

## Constraints
- Keep 5-tab structure and all current features (edit/delete, isolated Spaces, SQLite offline-first, light + dark mode).
- Native controls and tab bar on phone; sidebar on wide screens; zero clipped text or broken grids.

## Direction contract

THESIS: Personal finance styled with Swiss SBB departure-board precision: cool alabaster enamel surfaces and a high-contrast obsidian "Next bills due" departure board replace the muted green banknote look and generic fintech cards.

OWN-WORLD: Alabaster enamel ground (light #F4F5F7 / dark #0B0E14), crisp white / dark-slate cards (#FFFFFF / #141821) with hairline borders (#DFE3EA / #252D3D), electric cobalt primary signal (#1D4ED8 / #60A5FA), and obsidian departure board (#0F1115 / #161B26) with countdown pills (vermilion #E11D48 <=3d, amber #D97706 <=10d, slate later). Zero guilloche rosettes; crisp tabular numerals throughout.

STORY: User opens Home, reads safe-to-spend with inset Income / Bills due / Spent KPI wells, immediately scans the obsidian departure board of next bills due with countdown badges and one-tap Mark paid, then drills into Cards, Plans, Gold, or Settings.

FIRST VIEWPORT: Header with title, space pill, and cobalt circular + button; clean alabaster safe-to-spend hero card with 3 inset KPI wells; obsidian Next Bills Due departure board starting immediately above the fold. On wide screens, 248pt sidebar plus measured two-column split.

FORM: Pick card (Transit Timetable), position 1 of 7 on the grounded list; seed:f50a62601ce03c6b.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance.
