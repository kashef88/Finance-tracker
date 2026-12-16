---
name: Finance Tracker
description: Transit Timetable personal finance for cards, pay-later plans, loans, savings and gold
colors:
  cobalt-signal: "#1D4ED8"
  cobalt-signal-soft: "#DBEAFE"
  obsidian-board: "#0F1115"
  obsidian-surface: "#1B202B"
  obsidian-ink: "#F8FAFC"
  obsidian-muted: "#94A3B8"
  obsidian-line: "#232836"
  alabaster-ground: "#F4F5F7"
  surface: "#FFFFFF"
  surface-alt: "#ECEFF3"
  well: "#EBEEF2"
  separator: "#DFE3EA"
  border: "#CDD4DF"
  ink: "#0F1115"
  ink-secondary: "#475061"
  ink-tertiary: "#647084"
  card-indigo: "#4F46E5"
  card-indigo-soft: "#E0E7FF"
  paylater-cyan: "#0284C7"
  paylater-cyan-soft: "#E0F2FE"
  loan-terracotta: "#C2410C"
  loan-terracotta-soft: "#FFEDD5"
  savings-blue: "#1D4ED8"
  savings-blue-soft: "#DBEAFE"
  gold-amber: "#B45309"
  gold-amber-soft: "#FEF3C7"
  fund-sky: "#0369A1"
  fund-sky-soft: "#E0F2FE"
  property-olive: "#4D7C0F"
  property-olive-soft: "#ECFCCB"
  income-emerald: "#059669"
  income-emerald-soft: "#D1FAE5"
  due-vermilion: "#E11D48"
  due-vermilion-soft: "#FFE4E6"
  warn-amber: "#D97706"
  warn-amber-soft: "#FEF3C7"
typography:
  display:
    fontFamily: "System (SF Pro on iOS, Roboto on Android, system-ui on web)"
    fontSize: "42px"
    fontWeight: 800
    letterSpacing: "-1.4px"
    fontFeature: "tnum"
  title1:
    fontFamily: "System"
    fontSize: "28px"
    fontWeight: 800
    letterSpacing: "-0.7px"
  title2:
    fontFamily: "System"
    fontSize: "20px"
    fontWeight: 700
    letterSpacing: "-0.4px"
  title3:
    fontFamily: "System"
    fontSize: "17px"
    fontWeight: 700
    letterSpacing: "-0.2px"
  body:
    fontFamily: "System"
    fontSize: "16px"
    fontWeight: 400
  body-strong:
    fontFamily: "System"
    fontSize: "15px"
    fontWeight: 600
  callout:
    fontFamily: "System"
    fontSize: "14px"
    fontWeight: 600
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
    fontWeight: 600
rounded:
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "20px"
  pill: "999px"
spacing:
  xxs: "4px"
  xs: "8px"
  sm: "12px"
  md: "16px"
  lg: "20px"
  xl: "28px"
  xxl: "40px"
---

# Design System: Finance Tracker (Transit Timetable)

## Overview

**Creative North Star: "Transit Timetable"**

Swiss SBB and metropolitan departure-board precision applied to daily personal finance. Cool alabaster enamel grounds (`#F4F5F7` light / `#0B0E14` dark), crisp hairline-ruled cards, electric cobalt primary actions (`#1D4ED8` / `#60A5FA`), and one signature **Obsidian Departure Board** (`#0F1115`) on Home that turns upcoming bills and card due dates into a scannable countdown board with vermilion (`<=3d`), amber (`<=10d`), and slate pills.

## Key Characteristics
- **Alabaster Enamel Hero Strip:** Clean white/dark-slate hero card with 800-weight tabular display figures and 3 inset KPI wells (`Income`, `Bills due`, `Spent`). No decorative guilloche or background clutter.
- **Obsidian Departure Board:** High-contrast dark surface dedicated to **Next bills due**, pairing fixed-width countdown pills (`TODAY`, `2 DAYS`, `8 DAYS`, `+3D`) with one-tap settlement actions.
- **High-Chroma Money Roles:** Indigo cards, cyan pay-later, terracotta loans, cobalt savings, amber gold, emerald income, vermilion due.
- **Measured Responsive Layout:** 5-tab bottom bar on phones; 248pt sidebar + measured `Split`/`Grid` columns on tablets and desktop web.
- **Full Light & Dark Parity:** Every surface, border, departure board, and browser scrollbar/selection adapts via `usePalette()`.
