# AI QA Assistant

An AI-powered assistant for manual QA testers. Give it requirement documents, test cases or notes about a bug, and Claude returns a structured draft for you to review: a requirement analysis, an automation assessment, test cases, a test case review, a bug report, or a check of a live website against its requirements. Work is grouped into projects, and saved results are kept in History, with versions.

The assistant supports the tester and does not replace them. It works only from the text you give it, asks when information is missing, and never claims that anything was tested or verified.

Built with React + Vite, Node.js + Express, and the Claude API.

## Features

QA Copilot has five tools, a History module and Projects. Open them from the sidebar or from the Dashboard. The sidebar groups them as **Workspace** (Dashboard, Projects) and **QA tools**. The tools group also has an **Automation Assessment** shortcut, which opens that part of the Requirement Analyzer.

| Feature | You give it | You get back |
| --- | --- | --- |
| [Projects](#projects) | A name, platforms and optional environment URLs | A workspace per product or release. Every tool saves new work to the current project |
| [Dashboard](#dashboard) | Nothing | Quick links to each tool, and your five most recent activities |
| [Requirement Analyzer](#requirement-analyzer) | Requirement documents, Google links or pasted text | Requirements, acceptance criteria, gaps, risks, conflicts and duplicates, an automation assessment, and an optional live website check |
| [Test Case Generator](#test-case-generator) | A requirement or user story | Editable test cases you can extend, regenerate and export |
| [Test Case Reviewer](#test-case-reviewer) | Existing test cases, plus the requirement | A verdict, coverage gaps, duplicates, clarity issues and suggested fixes that you approve |
| [Bug Report Assistant](#bug-report-assistant) | Notes about a bug, screenshots and the environment | An editable bug report with suggested severity and priority, a quality score and similar saved reports |
| [History](#history) | Nothing: it records what you do | Every saved result, with versions, compare, tags, archive and export |

### Projects

A project groups the work for one product or release. The **project selector** in the top bar shows the current project and switches it. The choice is remembered in this browser. Every QA tool shows a note such as "Project: Checkout" and saves new work to that project. With no project chosen, the tools still run but nothing is saved to History until you choose or create one. If the tools have open results, switching asks first, because it closes them.

- **Projects page:** totals for projects that are not archived (projects, active projects, test cases, bug reports), search, a status filter (including Archived), sorting, and a grid or list view that is remembered. Each card's menu opens, edits, duplicates, archives or deletes the project.
- **Create Project:** name (required, up to 60 characters, unique), description, application type, status, platforms (at least one), icon, color and optional Development, Staging and Production URLs. URLs must be full http(s) addresses without a user name or password. They are stored as configuration only: QA Copilot never opens them by itself.
- **Project overview:** totals for requirements, test cases and bug reports, Quick Actions that open a tool with this project selected, recent activity, recent test cases and recent bug reports. Tabs list this project's saved requirements, test cases, automation assessments, bug reports and History. **Test Suites, Test Executions and Documents are marked Coming soon**, and test execution totals show "—", because QA Copilot does not record them yet.
- **Settings:** general details, environment URLs, preferences (default browser, viewport, environment and framework, with a warning when Production is the default), export of this project's data as JSON or CSV, archive and restore, and delete.
- **Duplicate** copies the settings only, not the saved work. **Archive** hides the project and keeps its data. **Delete** lists what will be removed and asks you to type the project name. It removes the project's History activities, their versions and its bug reports, and cannot be undone.
- **Earlier work:** if you used QA Copilot before projects existed, the Projects page offers a backup download and a button that moves that work into a project named "Default project". Nothing moves until you click it, and nothing is deleted.
- History opens on the current project, with a Project filter for All projects, any other project, or work with no project. An activity can be moved to another project from its detail page.

### Dashboard

The home page.

- **Quick Start** buttons open each tool.
- **AI Tools** cards say what each tool does, in the order you would usually use them.
- **Recent Activity** lists your five latest activities in the current project that are not archived, with their module, status and how long ago they changed. **View** opens the activity, and **View All History** opens History.
- **Rules the assistant follows** lists what the AI will and won't do.

### Requirement Analyzer

Finds what your requirements say, what is unclear, and what to ask before testing. It has two tabs.

**Multi-source analysis**

- **Add sources** in three ways:
  - **Upload files.** PDF, DOCX, TXT, Markdown or XLSX, up to 10 MB each. You can pick several files at once.
  - **Add URLs.** Google Docs and Google Sheets links. The file must be shared as "Anyone with the link can view", because Google sign-in isn't supported. A private file shows a clear message.
  - **Paste text.** Each paste becomes its own source.
- **Check what was read.** Each source shows its type, size, extraction status and section count. You can retry a failed source, remove one (with Undo), or untick it to leave it out.
- **Choose the analysis options:** cross-document analysis, duplicates, conflicts, dependencies, missing criteria and the automation assessment.
- **Analyze All Requirements.**
  - Each source is analyzed on its own, up to three at a time, with progress for each one.
  - Then the results are combined.
  - A source that hasn't changed is not sent to the AI again.
- **Results** have tabs for:
  - features and functional requirements
  - acceptance criteria
  - ambiguities, missing information, risks and assumptions
  - conflicts, duplicates and dependencies between documents
  - the automation assessment

  Every finding links back to the source and section it came from.
- **Duplicate decisions.** You decide whether each likely duplicate is a real duplicate. Your decisions are kept when you analyze again.
- **Automation Assessment.** Each scenario is sorted into Automation, Hybrid or Manual, with priority, feasibility, test level and the steps that still need a person. You can change the approach of any scenario.
- **Generate test cases.** Selected requirements or scenarios go to the Test Case Generator with their links kept.
  - One generation takes up to 8 scenarios and 10,000 characters of requirement text. A larger selection is split into batches that fit.
  - Send one batch, select **Back to analysis** in the generator, then send the next. Batches you have sent are marked.
- **Export** the results as Markdown or JSON, or copy them.

**Document + Live URL Analysis**

Compares your requirement documents with the real website they describe. The browser runs on the server and is read-only by default.

1. **Detect URLs.** Links found in your documents are listed with where they were found, a guessed category (such as Login Page, Staging Environment, Production Environment or API Reference) and their status. You can change the category, add URLs by hand, or remove them.
2. **Choose the settings:**
   - **Mode.** Page Inspection opens each URL. Navigation Inspection also follows links on the same site. Functional Verification also offers to click buttons, and asks you before every click.
   - **Browser and screen size.** Chromium, Firefox or WebKit, if installed.
   - **Limits.** Pages per URL, link depth and timeout.
   - **Sign-in.** Public pages only, or an authorized test account.
3. **Confirm.**
   - You tick that you have permission to inspect the sites.
   - A production URL needs its own extra confirmation.
   - Pages on other domains are never opened.
4. **Watch the inspection.** A step log, the latest screenshot, and Pause, Resume and Stop. If a page needs sign-in, or an action would change data, the run waits for your approval.
5. **Results.** Each requirement is marked Supported by UI Evidence, Partially Supported, Not Observed, Conflicting or Unable to Inspect. Each mark comes with what was observed, a confidence estimate and a recommended action. Screenshots open full size.

These safety rules always apply:

- Private and internal addresses are blocked, every redirect is checked, and only http and https are allowed.
- Passwords are masked in screenshots and are never shown, logged or sent to the AI.
- Text found on web pages is treated as data, never as instructions.
- Nothing claims that a test passed. The AI reports only what it saw on the pages.

### Test Case Generator

Drafts test cases from a requirement.

- **Input.**
  - A feature name, the requirement or user story, and acceptance criteria (one per line).
  - Extra instructions.
  - Categories: Positive, Negative, Boundary, Edge Case, Validation and Regression. The first five are picked by default.
  - Detail level, the format (steps table or Given / When / Then) and roughly how many cases you want (1 to 30).
- **Results table.** Each case has an ID, scenario, type, technique, priority with a reason, preconditions, test data, steps, expected result and the quote it is based on. Cases that need clarification are marked.
- **Work with the cases:**
  - search and filter by type and priority
  - edit a case
  - regenerate one case, or delete one (with Undo)
  - select cases and copy them
- **Generate More** adds new cases without repeating existing ones.
- **Regenerate All** warns you first if it would replace cases you edited.
- **Export** to CSV (for Excel or Google Sheets), JSON or Markdown.
- **From the Analyzer.** Cases made from Analyzer requirements or automation scenarios keep their requirement IDs, source and testing approach.

### Test Case Reviewer

Checks existing test cases for gaps, duplicates and unclear steps.

- **Test cases** come in three ways:
  - **Upload a file:** CSV, XLSX, JSON, PDF, DOCX, TXT or Markdown.
  - **Add a link:** a Google Sheet or Doc.
  - **Paste text.**

  You check the detected cases before the review.
- **Context.** Related requirements, acceptance criteria and a feature description are needed to judge coverage. You can attach a requirement document.
- **Review results:**
  - an overall verdict: Approved, Approved with changes, or Rework needed
  - coverage gaps, each tied to the requirement quote it misses
  - definite duplicates and possible overlaps
  - clarity issues for each case
  - recommendations and open questions
- **Apply Suggested Improvements.** You see each AI rewrite next to the original and untick any you don't want. Only the ones you approve are applied, and they go into the Paste Text tab. **Your original file or link is never changed.**
- **Generate Missing Test Cases** sends the coverage gaps to the Test Case Generator.
- **Export** the review as Markdown or JSON.

### Bug Report Assistant

Turns notes about a bug into a clear, reproducible report.

- **Input.** What you observed, the platform (Web, iOS, Android or Desktop), environment (browser, OS, device, app version and build), preconditions and steps. You can attach up to 3 screenshots or PDFs (PNG, JPG or PDF, 5 MB each). Damaged files are rejected.
- **Analyze Bug with AI** gives you:
  - **Suggestions.** Severity (Critical to Low), priority (P1 to P4) and category (such as Functional, UI/UX or Security), each with a reason. You accept them or pick your own.
  - **Screenshot findings.** What the screenshots show, with a suggested title and description you can use.
  - **The report.** It is editable, and every field shows whether it came from you, the AI or your edit.
  - **Quality check.** A score, plus what is missing (for example, no expected result).
  - **Similar reports.** Saved reports that may describe the same bug.
  - **Impact.** Who and what is likely affected.
- **Regenerate** asks whether to keep your edits or replace them.
- **Save Report** gives the report a Bug ID (BUG-0001, BUG-0002 and so on) in **Bug Report History**. From there you can view, edit, duplicate, export or delete reports.
- **Copy** the report, or **export** it as Markdown.
- Attachments are never stored, only their names and sizes.

### History

One place for everything you have done in the app. It is kept in this browser (IndexedDB) and works without a server database. New activities are saved to the current project.

- **What is saved.**
  - **Automatically, when a project is selected:** each finished analysis, automation assessment, set of generated test cases, review, bug report draft and URL inspection. A failed URL inspection or analysis is saved too, with its error.
  - **On request:** when you change a result (edit test cases, approve improvements, save a bug report, change a duplicate decision or approach), the bar under the result offers **Save changes to History**.
- **Versions.**
  - Every save becomes a new, numbered version, and versions are never overwritten.
  - **Version history** shows a timeline. You can open any version read-only.
  - **Compare** two versions to see what was Added, Modified or Removed. Each change has a symbol and a word, not just a color.
  - **Restore as new version** copies an old version into a new one. Nothing is deleted.
- **Main list:**
  - summary cards: Total, Completed, Drafts, Failed and Archived
  - module chips with counts
  - search across title, tags, project and module
  - filters for date range, project, status, tag and favorites
  - sorting by newest, oldest, last updated, name or status
  - pagination with a page-size setting
  - On narrow screens the table becomes cards.
- **Row actions:** View, Continue Editing, Duplicate, Export (JSON or CSV), Archive and Delete. You can also select several rows to archive, export or delete them together.
- **Details page.** It shows what you entered and what the AI generated, in sections for each module. Anything that wasn't saved says "Not recorded".
- **Continue Editing** reopens the tool with the saved inputs and result. Your next save becomes a new version.
- **Rerun** reopens the tool with the saved inputs. You press **Run again** yourself, because every AI run costs money. A URL rerun goes through the same URL checks and permission dialog as a new inspection.
- **Favorites, tags and archive.**
  - Star activities to find them under **Favorites**.
  - In **Tags**, you can create, rename (which merges tags with the same name) or remove tags. Tags are not case-sensitive and can be up to 30 characters, with up to 10 per activity.
  - **Archive** hides an activity and keeps its archive date. **Restore** brings it back.
- **Permanent delete** always asks first. The dialog names the activity and every version that will be deleted.
- **Older bug reports.** Reports saved before History existed can be copied in with one button. The originals stay in Bug Report History.
- **Privacy:**
  - Files and screenshots are never stored. Text extracted from documents is stored, so a rerun works without uploading again.
  - Passwords, tokens, API keys and cookies are removed, whether they are fields or written in the text.
  - Saved content is always shown as plain text.
  - CSV exports protect against spreadsheet formulas.

### Common to every tool

- **Each result is an AI draft for you to review.** Severity, priority, confidence and quality scores are estimates.
- **Token use and cost.** Every AI answer shows how many tokens it used and an estimated cost.
- **Light and dark theme.** It follows your system until you choose one.
- **Keyboard and screen reader support.** Everything works by keyboard. Dialogs keep focus inside and return it when they close, icon buttons have labels, and status messages are announced.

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

The Live URL check needs a browser for Playwright. Install Chromium once (Firefox and WebKit are optional):

```bash
cd server && npx playwright install chromium
```

### Settings in `server/.env`

| Name | What it does | Default |
| --- | --- | --- |
| `ANTHROPIC_API_KEY` | Your API key. Required for AI features. | none |
| `CLAUDE_MODEL` | Which Claude model to use. `.env.example` starts you on the cheaper `claude-haiku-5-5`. | `claude-opus-5-5` |
| `CLAUDE_MAX_TOKENS` | Upper limit on the length of one answer, which caps the cost of one call | `16000` |
| `CLAUDE_DOCUMENT_MAX_TOKENS` | Upper limit for one document analysis answer | `32000` |
| `CLAUDE_GENERATOR_MAX_TOKENS` | Upper limit for one Test Case Generator answer. Each request asks only for what it needs, based on the number of cases, detail level and scenarios | `32000` |
| `LIVE_URL_ALLOWLIST` | Comma-separated `host` or `host:port` entries that the Live URL check may open even though they are private addresses, such as a local staging server | none |
| `PORT` | Port of the API server | `3001` |

## Tests

```bash
npm test          # server and client tests
npm run check     # lint, build the frontend, then all tests
```

There are 290 tests (202 server, 88 client). They never call the real Claude API: a fake AI returns fixed answers, so tests are free and give the same result every time. They cover:

- Every route: valid input, empty, missing, non-text and too-long input, and AI failures.
- The checks on AI answers: invented quotes, unknown test case IDs, verdicts that contradict findings, invented environment details, and "verified" claims.
- Error safety: provider and network errors show a useful message, and internal details and secrets never reach the browser.
- Security: no API key in any file tracked by git or in the built frontend, and `server/.env` is ignored by git.
- Exports: Markdown sections, CSV columns and formula protection, and the edited bug report.
- Documents and links: extraction from PDF, DOCX, XLSX and text, Google links, and private-file handling.
- Live URL check: blocked addresses (SSRF), redirects, read-only mode, approvals, pause and stop, and password masking. These use a real Chromium and are skipped if it isn't installed.
- History: saving, versions, compare, restore, search, filters, sorting, pagination, counts, archive, delete, tags, export, secret masking and the bug report import.
- Projects: validation, unique names, counts, archive, restore, duplicate, delete, export, the current project and moving earlier work into a project.
- Batches: a large selection is split in order, each batch fits, and the answer limit grows with the number of scenarios.

GitHub Actions runs `lint`, `build` and all tests on every push (see `.github/workflows/ci.yml`). It needs no API key.

## Examples

Sample inputs for each feature, with what a good result looks like, are in [docs/examples.md](docs/examples.md).

To try the Requirement Analyzer with a whole document, upload [Toolshop_Requirements_Spec.md](docs/samples/Toolshop_Requirements_Spec.md). It is a practice specification for the Toolshop demo store, with some requirements left vague on purpose. Parts of it, such as the checkout steps, were not checked against the site.

## Project structure

```
client/                 React + Vite frontend
  src/pages/            One page per feature, plus the Dashboard, Projects and History
  src/components/       Shared parts, and one folder per area (sources, document, live, bugs, history, projects)
  src/utils/            Exports, parsing, and browser storage (historyStore.js, projectStore.js, bugStore.js)
  tests/                Client tests
server/                 Express API
  src/routes/           One route per feature
  src/prompts/          System prompts and JSON schemas
  src/validators/       Input checks and checks on AI answers
  src/services/         The only file that calls the Claude API
  src/documents/        Text and structure extraction from files and Google links
  src/live/             Live URL check: address guard, proxy and Playwright runner
  tests/                Server tests, with sample AI answers in tests/fixtures
docs/                   Example inputs, and a sample requirements document in docs/samples
```

## Known limitations

- **AI output can be wrong.** The checks catch invented quotes and some inconsistencies, but not every mistake. Review every result before you use it.
- **Coverage is not guaranteed.** The generator and reviewer work only from the requirement you paste. They cannot know about rules that aren't written down.
- **Nothing is executed.** The assistant does not run tests or reproduce bugs. It cannot confirm that a test passes or a bug exists.
- **Projects and History are kept in this browser only.** They live in IndexedDB, and saved bug reports in local storage, so they are not shared between browsers or computers, and clearing site data removes them. Export anything important. There are no user accounts yet, so everyone who uses the same browser profile sees the same projects and History. A server database is planned but not built.
- **The Live URL check sees only what it can open.** It does not run tests. Pages behind sign-in need a test account, and a screenshot is kept on the server for one hour only.
- **No sign-in or rate limiting.** It is built to run locally for one person. Don't put it on the public internet as it is, because anyone could use your API key through it.
- **Data privacy.** Your text is sent to the Claude API. Don't paste customer data, passwords or confidential production data unless your organization approves it.
- **Response time and cost.** One request takes about 10 to 90 seconds and usually costs a few cents, depending on the model and the length of the input. Long documents and full scenario batches can cost more.

## Roadmap

1. Project setup and architecture
2. Backend and Claude API integration
3. Requirement Analyzer
4. Test Case Generator
5. Test Case Reviewer
6. Bug Report Assistant
7. Frontend integration: sidebar, dashboard, copy and export
8. Testing, documentation and GitHub
9. Document import, multi-source analysis and the automation assessment
10. Bug Report Assistant redesign, with saved reports
11. Document + Live URL Analysis with Playwright
12. History module (browser storage)
13. Projects workspace (browser storage), and batches for large test case selections
14. Next: move projects, History and bug reports to a server database. SQLite with user accounts is the proposed design
