# Dashboard page redesign

Reviewed on branch `feat/dashboard-planner` with a 900-row sample sales file (Order Date, Region, Product, Units, Revenue, Cost, Profit, Target, Rating), at 1024×768 and 375×812.

## What is wrong today

| # | Problem | Evidence | Severity |
|---|---|---|---|
| 1 | The card value covers all time, but its % badge compares one month with the one before. "1.1M, +1%" reads as if the total grew 1%. | `buildKpis` in `planner.ts` | High |
| 2 | A rise in Cost is shown in green. | "Total Cost +4%" | High |
| 3 | "Units reached 721% of Target". `Target` belongs to Revenue, not Units. | halfDoughnut pairing in `planner.ts` | High |
| 4 | Region chips filter the charts but not the cards, so the two disagree. | `DashboardPage.tsx` | High |
| 5 | About 16 charts, 7,200px of scrolling (10,900px on a phone), no focal point. Cost versions repeat Revenue ones. | screenshot | High |
| 6 | On a phone the search box shrinks to an empty square over the brand name, and the Menu button covers the chips. | 375px screenshot | High |
| 7 | Every chart explains why it was picked, which pushes the finding below the chart. | `ChartCard` | Medium |
| 8 | "Rows removed 2" although no data row was lost. It likely counts the header and a trailing blank line. | `rowsRead - rowsKept` | Medium |
| 9 | Muted text (`#8a94a6`, `#788296`) is below 4.5:1 on white. Charts are bare canvases with no text alternative. | WCAG 1.4.3, 1.1.1 | Medium |

## 1. Brief

- **Who (assumed):** a business user, not an analyst, who uploads a spreadsheet now and then, mostly on a laptop.
- **Job:** "What happened, what changed, and what is driving it?" Done means they can repeat one headline and one cause.
- **Data:** any tabular file. What matters most: the main measure, the date column, and the top category.
- **Context:** keep the sidebar, page name, top-bar search, month picker and KPI cards where they are. All processing stays in the browser.
- **Goal (SMART):** in a test with 5 first-time users, at least 4 can say how the main measure moved last month and which group contributes most, within 30 seconds of upload.
- **HEART:** Task success. Metric: completion rate and time on task.

## 2. Design direction

- **Density:** focus. A short summary first, exploration on request.
- **Focal point:** the main measure (Revenue here) and its change.
- **Primary flow:** upload, then read. Zero clicks to the answer.
- **Tone:** calm and factual.
- **Remove:** the "why this chart" paragraphs, candlestick (open and close of unordered rows means nothing), radar, repeated Cost charts, the Records card, the bottom Data health card.

## 3. Design

```
Dashboard
sales_2025_2026.csv · 900 rows · Jan 2025 – Nov 2026 · ● 99.8% complete ›

Region [East] [North] [South] [West]        Showing 900 of 900 rows   (sticky)

┌ Total Revenue ──────────┐ ┌ Total Profit ───┐ ┌ Total Cost ──────┐
│ 1.1M            (large) │ │ 387.8K          │ │ 683.9K           │
│ Oct 2026: ▲ +1% vs Sep  │ │ Oct: ▼ −7%      │ │ Oct: ▲ +4%  (red)│
└─────────────────────────┘ └─────────────────┘ │ 15 values missing│
                                                └──────────────────┘
┌ How is Revenue changing? ────────────────────────────────────────┐
│ 2026 is 6% above 2025 over the same 10 months.                   │
│ [ monthly line: this year solid, last year dashed ]              │
└──────────────────────────────────────────────────────────────────┘
┌ Which products earn the most? ─┐ ┌ Where does Revenue go? ───────┐
│ [ ranked horizontal bars ]     │ │ [ waterfall to Profit ]       │
└────────────────────────────────┘ └───────────────────────────────┘
[ Show 8 more charts ⌄ ]
```

**Header.** Heading stays "Dashboard". The subline adds the date span and completeness, which links to Data Quality. Cleaner warnings, if any, show as one line under it with a link to Data Cleaning. (Trust is checked before the numbers are read, not after 7,000px.)

**Filters.** Chips, search and period all drive cards and charts alike. "Clear filters" resets all three.

**KPI cards.** Up to three, main measure first and wider.
- The value is always the total (or average) of the filtered rows.
- The change line names both periods: "Oct 2026: +1% vs Sep 2026". Never a bare percentage.
- When a month or year is picked, compare with the previous month or year, taken from the unfiltered rows.
- Arrow and sign show direction. Colour shows good or bad: revenue and profit up is good, cost and tax up is bad, any other measure stays grey.
- Record count lives in the header. If a file has no measure, show one Records card.

**Charts.** Three by default, each titled with its question and followed by a one-sentence finding above the plot.

| Slot | Question | Chart | If the data cannot support it |
|---|---|---|---|
| Trend (wide) | How is X changing? | year on year lines, else one monthly line | no date column: skip, ranked bars go wide |
| Drivers | Which groups contribute most? | sorted horizontal bars, top 8 plus Other | histogram of X |
| Third | Where does X go? | waterfall | next best-scoring chart |

Everything else sits under "Show N more charts", closed by default, in the current sections.

**States**

| State | What shows |
|---|---|
| No file | current welcome screen, unchanged |
| Loading | current upload spinner; skeleton of cards and trend if over 1s |
| Load error | current dismissible alert; the previous dataset stays |
| Filtered to zero | one panel replaces cards and charts: "No rows match these filters." + **Clear filters** |
| Partial | card: "15 values missing"; chart: "Nov 2026 is incomplete" |
| One period only | no change line, no trend chart |
| Chart cannot be built | current "Not enough data for this chart" message |
| No permission | N/A, local file with no accounts |

**Phone (under 650px).** Top bar is two rows: brand, Menu and Upload, then search and period. Cards stack in one column. Chips scroll sideways inside their row. Chart height 240px. Targets 44px.

## 4. Self-review

| Check | Result |
|---|---|
| Specific to this app, one focal point, fewest steps | Pass |
| All states and variable content | Pass on paper |
| Colour not the only signal, text alternatives | Pass if built as in §10 |
| Risky actions | N/A, nothing destructive on this page |
| 320px and 200% zoom | Not verified until built |
| Tested with users | Not done |

## 5. Developer handover

1. **Scope.** Desktop and mobile web. Breakpoints 1000px (cards and charts to one column below the main card) and 650px (above). React, ECharts, existing CSS. No new library.
2. **Feasibility.** All data is already in `dataset` and `plan`. New work: previous-period comparison, a horizontal ranked-bar option, a featured-versus-more split in the plan. Filtering rebuilds on the main thread (about 3s at 500k rows); rebuilding only visible charts helps, since hidden ones can wait until opened.
3. **Structure.** `<title>` "Dashboard · {file}", `lang="en"`. Header, nav, main. H1 Dashboard, H2 per region ("Key numbers", visually hidden; "More charts"), H3 per chart. Focus order matches reading order.
4. **States.** See the table in §3.
5. **Variable content.** 0–3 KPI cards, 0 to many charts, no chips above 12 values. Long column names wrap to two lines in titles and truncate with a tooltip in chips and axis labels. Hide the "more" button when N is 0.
6. **Naming and files.** `DashboardPage.tsx` (header, cards, empty panel), `AutoCharts.tsx` (move chip state up to the page so cards can use it), `planner.ts` (KPI comparison, pairing, featured charts), `chartOptions.ts` (ranked bars), `App.css`. Reuse `KpiCard`, `ChartCard`, `COST_WORDS`, `TAX_WORDS`, `EmptyState`.
7. **Placeholders.** Missing value "–". No images.
8. **Units.** rem for type, relative layout, current evergreen browsers.
9. **Assets.** Existing `Icon.tsx` SVGs; add an up and down arrow.
10. **Accessibility.** Muted text becomes `#5f6a7f`. Each chart wrapper gets `role="img"` and `aria-label` of title plus finding (a data table is a later step). Change line reads in words ("up 1 percent"). Filter result count in `aria-live="polite"`. "More charts" is a `<details>` element. Respect reduced motion, ECharts animation included.
11. **Microinteractions.** Keep current transitions. No animation on filter changes beyond ECharts' own.
12. **Measurement.** The 5-person test in §1, then a SUS survey. No analytics, to keep data local.
13. **Open decisions**
    - **Target pairing.** Recommend drawing the gauge only when the two column names share a word, or the actual is between 30% and 300% of the target.
    - **Which measure is "main".** Recommend revenue words, then profit words, then the first summed measure.
    - **Rows removed.** Fix the count in `cleaning.ts` so header and blank lines are not reported as removed.
    - **Search result keyboard access.** The list claims `role="listbox"` but has no keyboard selection. Out of scope here.

## Build order

1. Fix wrong information: problems 1–4.
2. Fix the phone layout and contrast: 6 and 9.
3. Shorten the page: 5, 7, 8.
