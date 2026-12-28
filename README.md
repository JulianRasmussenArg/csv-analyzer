# csv-analyzer

An agent that answers questions about your CSV files. The idea: you upload a file, ask "Which month had the most sales?", and get the number, a chart, and the calculation behind it.

> Work in progress. So far there is the server, the landing page with a language selector, and the tests.

## Run it locally

You need Node.js 22 or later.

```bash
npm install
npm run dev
```

Open <http://localhost:3000>. To use another port, set the `PORT` variable.

## Tests

```bash
npm test
```

## Structure

- `src/`: Express backend, which also serves the page
- `public/`: frontend in HTML, CSS and JavaScript, with no build step
- `public/locales/`: interface text, one file per language
- `test/`: tests that use the Node.js test runner

## Languages

The interface is in English by default, and the selector on the page switches it to Spanish. To add a language:

1. Copy `public/locales/en.json` to `public/locales/<code>.json` and translate the values.
2. Add the language to the `languages` list in `public/i18n.js`.

The tests fail if a language is missing any text.

## Next steps

- [ ] Upload and read a CSV
- [ ] Calculation tools: filter, group and sum
- [ ] Chat with the agent, answering in the selected language
- [ ] Charts
- [ ] Deployment
