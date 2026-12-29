# csv-analyzer

An agent that answers questions about your CSV and Excel files. Upload a file, ask "Which month had the most sales?", and get the number, a chart, and the calculation behind it.

**[Try it live](https://csv-analyzer-xs5p.onrender.com/)**. There is a sample file, so you don't need your own. The first visit can take about a minute, because the free server goes to sleep when nobody uses it.

![The question "Which month had the most sales?", answered with December 2025, a total of 10,527.95 and a line chart of sales by month](docs/screenshot.png)

## Run it locally

You need Node.js 22.9 or later.

```bash
npm install
npm run dev
```

The agent uses the [Claude API](https://platform.claude.com/), which is paid. Copy `.env.example` to `.env` and put your API key there, or sign in with `ant auth login` ([ant CLI](https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart)). Git ignores `.env`. Without a key everything works except the answers.

It uses Claude Haiku 5.5, the cheapest model. To try a more capable one, set `CLAUDE_MODEL` in `.env`, for example to `claude-sonnet-5-6`.

Open <http://localhost:3000>. To use another port, set the `PORT` variable.

## Deploy

[`render.yaml`](render.yaml) sets up the backend and the page as one free [Render](https://render.com/) service. [Create it from this repository](https://render.com/deploy?repo=https://github.com/JulianRasmussenArg/csv-analyzer) and enter your `ANTHROPIC_API_KEY` when Render asks for it. After that, Render deploys every change to `main` that passes the tests.

Because every question costs money, each visitor can ask 10 questions every 10 minutes, and the whole site 200 a day. Also set a spend limit in the Claude Console.

| Variable | Default | What it does |
| --- | --- | --- |
| `ANTHROPIC_API_KEY` | | Key for the Claude API |
| `CLAUDE_MODEL` | `claude-haiku-5-5` | Model that answers |
| `DAILY_QUESTIONS` | `200` | Questions a day for the whole site |
| `TRUSTED_PROXIES` | `0` | Proxies in front of the app, needed to tell visitors apart |
| `PORT` | `3000` | Port to listen on |

## Tests

```bash
npm test
```

## Supported files

- CSV or Excel (`.xlsx`), up to 5 MB, with column names in the first row
- CSV files separated by commas, semicolons, tabs or `|`
- Numbers written as `1,234.56` or `1.234,56`, with or without a currency symbol
- Dates written as `2025-12-31`, `31/12/2025` or `12/31/2025`, and months as `2025-12` or `202512`
- Missing values left empty or written as `NA`, `N/A`, `NaN`, `null` or `-`

From an Excel file, the app reads the first sheet that has data and shows its name. It uses the formula results saved in the file and treats errors such as `#DIV/0!` as missing. Older `.xls` files and files with a password have to be saved as `.xlsx` without a password first.

This app reads files in memory to answer each request and never stores them. To answer a question, it sends Claude the conversation, the column names, the first three rows and the results of the calculations, not the whole file.

A small `.xlsx` file can expand to a huge one, so `src/excel.js` reads each one in a separate process with limited memory and time.

## Job applications

The "Job applications" section is a board with one column per stage: sent, in progress, interview, offer and rejected. For now it shows made-up data from `public/samples/applications.json`. The next steps are an agent that reads the news from emails and a read-only Gmail connection.

## How the agent works

`src/agent.js` gives Claude the question, a description of the file and one tool, `query_data`. Claude decides which queries to run, reads the results, corrects itself if a query fails, and writes the answer in the language selected on the page. The page shows each query as it runs and the answer as it is written. When the answer is complete, it adds the queries behind it, and draws a chart when a query groups the data by one column: a line for dates, bars for everything else.

## Calculations

`src/query.js` does the math, so the agent never has to: it filters rows, groups them (dates also by year, quarter, month or day), and works out counts, sums, averages, minimums and maximums. For example, this finds the month with the most sales:

```js
runQuery(parseCsv(file), {
  groupBy: [{ column: 'date', by: 'month' }],
  metrics: [{ op: 'sum', column: 'total' }],
  sort: { by: 'sum(total)', direction: 'desc' },
  limit: 1,
});
```

Dates such as `1/2/2025` are read with the day first, unless another date in the column shows that the month comes first.

## Structure

- `src/`: Express backend, which also serves the page
- `public/`: frontend in HTML, CSS and JavaScript, with no build step
- `public/samples/`: sample data, all made up
- `public/locales/`: interface text, one file per language
- `test/`: tests that use the Node.js test runner

## Languages

The interface is in English by default, and the selector on the page switches it to Spanish. To add a language:

1. Copy `public/locales/en.json` to `public/locales/<code>.json` and translate the values.
2. Add the language to the `languages` list in `public/i18n.js`.

The tests fail if a language is missing any text.

## Next steps

See the [open issues](https://github.com/JulianRasmussenArg/csv-analyzer/issues).
