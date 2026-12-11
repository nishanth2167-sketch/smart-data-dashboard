# DataFlow

DataFlow turns a spreadsheet into a dashboard in your browser.
Drop in a CSV or Excel file and it cleans the data, works out what each column means, and picks the charts worth showing.
Nothing is uploaded to a server: the file is read and charted on your own machine.

![DataFlow dashboard](docs/screenshot.png)

<!-- Screenshot placeholder: save a 1440px-wide capture of the Dashboard as docs/screenshot.png -->

## Run it

You need [Node.js](https://nodejs.org) 20.19 or newer.

```powershell
npm install
npm.cmd run dev
```

Then open http://localhost:5173 and upload a file. On macOS or Linux, use `npm run dev`.

Other scripts:

| Command | What it does |
|---|---|
| `npm test` | Runs the tests (Vitest) |
| `npm run lint` | Checks the code with ESLint |
| `npm run build` | Type-checks and builds the app into `dist/` |
| `npm run preview` | Serves the built app |

## Tech stack

- React 19 and TypeScript, built with Vite
- Apache ECharts for the charts
- Motion for page and menu animations
- Papa Parse for CSV and SheetJS (`xlsx`) for Excel files
- Vitest, Testing Library and jsdom for the tests

## Demo files

`demo-datasets/messy_sales.csv` is a sales export with the usual problems: title lines above the header, mixed date formats, currency symbols, blank and repeated header rows, and missing amounts. Upload it to see the cleaning and the charts at work.

## How it works

1. **Read** (`src/data/reader.ts`): reads CSV, TSV, TXT or Excel into a grid of cells.
2. **Clean** (`src/data/cleaning.ts`): finds the header row, drops junk rows, and turns money, percentages and dates into real values.
3. **Detect column types** (`src/data/semantic.ts`, `src/profiling.ts`): marks each column as a measure, a category, a date, a yes/no flag or an ID.
4. **Pick charts** (`src/data/planner.ts`): tries each chart template with the columns it needs, scores the results, and keeps the best ones without repeats.
5. **Draw** (`src/components/AutoCharts.tsx`, `src/components/chartOptions.ts`): renders the picked charts with ECharts and rebuilds them when you change the date range, search or filter chips.
