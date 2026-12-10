# AI QA Assistant

An AI-powered assistant for manual QA testers. Paste a requirement, test cases or notes about a bug, and Claude returns a structured draft for you to review: a requirement analysis, test cases, a test case review, or a bug report.

The assistant supports the tester and does not replace them. It works only from the text you give it, asks when information is missing, and never claims that anything was tested or verified.

Built with React + Vite, Node.js + Express, and the Claude API.

## Features

| Feature | You give it | You get back |
| --- | --- | --- |
| Requirement Analyzer | A requirement or user story | Functional requirements, acceptance criteria, ambiguities, risks and clarification questions, each tied to a quote from your text |
| Test Case Generator | A requirement, plus optional context | Positive, negative, boundary, edge and validation test cases with ID, scenario, preconditions, steps, data, expected result, type and priority |
| Test Case Reviewer | Existing test cases, plus the requirement (recommended) | A verdict, coverage gaps, definite duplicates and possible overlaps, clarity issues with suggested fixes, and recommendations |
| Bug Report Assistant | Notes about a bug, plus the environment | An editable bug report with suggested severity and priority, and questions about anything missing |

Every result can be copied, or downloaded as Markdown or JSON. Test cases can also be downloaded as CSV for Excel or Google Sheets.

## How it works

```
React page  ──POST /api/...──▶  Express route  ──▶  Claude API
   ▲                              │  1. validate the input
   │                              │  2. send a system prompt + a JSON schema
   │                              │  3. check the answer (quotes, consistency, "verified" claims)
   └──────── JSON + warnings ─────┘  4. respond with the result, warnings and token cost
```

- **Structured output.** Each feature sends Claude a JSON schema, so the answer always has the same shape and the page can display and export it.
- **Grounding checks.** The server checks that quotes, test case IDs and environment details really appear in your input. Anything that doesn't match becomes a warning on the page.
- **Human in the loop.** Every result is labeled as an AI draft. Severity and priority are suggestions. The bug report is editable before you export it.
- **API key safety.** The key lives only in `server/.env`. The browser talks to our server, never to Claude directly.
- **Cost awareness.** Every answer shows its token count and an estimated cost.

## Run it locally

You need Node.js 22.9 or newer and an [Anthropic API key](https://console.anthropic.com/).

```bash
npm run install:all
cp server/.env.example server/.env
```

Open `server/.env` and paste your key after `ANTHROPIC_API_KEY=`. Then start both parts in two terminals:

```bash
cd server && npm run dev
```

```bash
cd client && npm run dev
```

Open http://localhost:5173.

### Settings in `server/.env`

| Name | What it does | Default |
| --- | --- | --- |
| `ANTHROPIC_API_KEY` | Your API key. Required for AI features. | none |
| `CLAUDE_MODEL` | Which Claude model to use. `.env.example` starts you on the cheaper `claude-haiku-5-5`. | `claude-opus-5-5` |
| `CLAUDE_MAX_TOKENS` | Upper limit on the length of one answer, which caps the cost of one call | `16000` |
| `PORT` | Port of the API server | `3001` |

## Tests

```bash
npm test          # server and client tests
npm run check     # lint, build the frontend, then all tests
```

There are 83 tests. They never call the real Claude API: a fake AI returns fixed answers, so tests are free and give the same result every time. They cover:

- Every route: valid input, empty, missing, non-text and too-long input, and AI failures.
- The checks on AI answers: invented quotes, unknown test case IDs, verdicts that contradict findings, invented environment details, and "verified" claims.
- Error safety: provider and network errors show a useful message, and internal details and secrets never reach the browser.
- Security: no API key in any file tracked by git or in the built frontend, and `server/.env` is ignored by git.
- Exports: Markdown sections, CSV columns and formula protection, and the edited bug report.

GitHub Actions runs `lint`, `build` and all tests on every push (see `.github/workflows/ci.yml`). It needs no API key.

## Examples

Sample inputs for each feature, with what a good result looks like, are in [docs/examples.md](docs/examples.md).

## Project structure

```
client/                 React + Vite frontend
  src/pages/            One page per feature, plus the dashboard
  src/components/       Copy and download buttons
  src/utils/            Exports to Markdown and CSV
  tests/                Client tests
server/                 Express API
  src/routes/           One route per feature
  src/prompts/          System prompts and JSON schemas
  src/validators/       Input checks and checks on AI answers
  src/services/         The only file that calls the Claude API
  tests/                Server tests, with sample AI answers in tests/fixtures
```

## Known limitations

- **AI output can be wrong.** The checks catch invented quotes and some inconsistencies, but not every mistake. Review every result before you use it.
- **Coverage is not guaranteed.** The generator and reviewer work only from the requirement you paste. They cannot know about rules that aren't written down.
- **Nothing is executed.** The assistant does not run tests or reproduce bugs. It cannot confirm that a test passes or a bug exists.
- **Results are not saved.** Results stay while the page is open and are lost on reload. Download anything you want to keep.
- **No sign-in or rate limiting.** It is built to run locally for one person. Don't put it on the public internet as it is, because anyone could use your API key through it.
- **Data privacy.** Your text is sent to the Claude API. Don't paste customer data, passwords or confidential production data unless your organization approves it.
- **Response time and cost.** One request takes about 10 to 90 seconds and costs a few cents, depending on the model and the length of the input.

## Roadmap

1. Project setup and architecture
2. Backend and Claude API integration
3. Requirement Analyzer
4. Test Case Generator
5. Test Case Reviewer
6. Bug Report Assistant
7. Frontend integration: sidebar, dashboard, copy and export
8. Testing, documentation and GitHub
9. Next: Playwright integration, where an agent proposes automated test runs, asks for approval, and attaches the results as evidence
