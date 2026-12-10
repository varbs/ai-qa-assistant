// Turns each feature's result into text you can paste into Jira, a doc or a spreadsheet.
// These are plain functions with no React, so they are easy to test (see client/tests).

const NOTE = '_AI-generated draft. Review before use. Nothing here has been run or verified._';

// "- a\n- b", or a fallback line when the list is empty.
function bullets(items, empty = '- None') {
  return items.length === 0 ? empty : items.map((item) => `- ${item}`).join('\n');
}

function numbered(items, empty = '- None') {
  return items.length === 0 ? empty : items.map((item, i) => `${i + 1}. ${item}`).join('\n');
}

// Joins sections with a blank line between them.
function sections(...parts) {
  return parts.filter(Boolean).join('\n\n') + '\n';
}

export function analysisToMarkdown(analysis) {
  return sections(
    '# Requirement analysis',
    NOTE,
    `**Readiness:** ${analysis.readiness}\n\n${analysis.summary}`,
    '## Functional requirements',
    bullets(analysis.functionalRequirements.map((r) => `**${r.id}** ${r.description} ("${r.sourceQuote}")`)),
    '## Acceptance criteria',
    bullets(analysis.acceptanceCriteria.map((r) => `**${r.id}** ${r.description} ("${r.sourceQuote}")`), '- None stated'),
    '## Ambiguities and gaps',
    bullets(analysis.ambiguities.map((a) => `**${a.id}** [${a.category}] ${a.problem}`)),
    '## Potential risks',
    bullets(analysis.risks.map((r) => `**${r.id}** (${r.level}) ${r.description} Test focus: ${r.testingFocus}`)),
    '## Clarification questions',
    bullets(analysis.clarificationQuestions.map((q) => `**${q.id}** ${q.question} Why: ${q.whyItMatters}`)),
    '## Assumptions',
    bullets(analysis.assumptions),
  );
}

export function testCasesToMarkdown(data) {
  const cases = data.testCases.map((tc) => sections(
    `## ${tc.id} ${tc.scenario}`,
    `**Type:** ${tc.type} · **Priority:** ${tc.priority} (${tc.priorityReason}) · **Technique:** ${tc.technique}`,
    `**Preconditions**\n${bullets(tc.preconditions)}`,
    `**Test data**\n${bullets(tc.testData)}`,
    `**Steps**\n${numbered(tc.steps)}`,
    `**Expected result**\n${tc.expectedResult}`,
    tc.needsClarification ? `**Needs clarification:** ${tc.clarificationNote}` : '',
  ).trim());

  return sections(
    '# Test cases',
    NOTE,
    data.summary,
    ...cases,
    '## Clarification questions',
    bullets(data.clarificationQuestions),
    '## Not covered',
    bullets(data.notCovered),
  );
}

// Spreadsheet cells: wrap in quotes and double any quote inside.
// A cell that starts with = + - or @ could run as a formula in Excel, so it gets a ' in front.
function csvCell(value) {
  let text = Array.isArray(value) ? value.join('\n') : String(value ?? '');
  if (/^[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

export function testCasesToCsv(testCases) {
  const header = ['Test Case ID', 'Test Scenario', 'Preconditions', 'Test Steps', 'Test Data',
    'Expected Result', 'Test Type', 'Priority', 'Needs Clarification'];
  const rows = testCases.map((tc) => [
    tc.id,
    tc.scenario,
    tc.preconditions,
    tc.steps.map((step, i) => `${i + 1}. ${step}`),
    tc.testData,
    tc.expectedResult,
    tc.type,
    tc.priority,
    tc.needsClarification ? `Yes: ${tc.clarificationNote}` : 'No',
  ]);
  return [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

export function reviewToMarkdown(review, coverageAssessed) {
  let gaps;
  if (!coverageAssessed) gaps = '- Not assessed: no requirement was given.';
  else if (review.coverageGaps.length === 0) gaps = '- No gaps found against the requirement given. This is not proof of complete coverage.';
  else gaps = bullets(review.coverageGaps.map((g) => `**${g.id}** (${g.severity}) ${g.missingScenario} ("${g.requirementQuote}") Why: ${g.why}`));

  return sections(
    '# Test case review',
    NOTE,
    `**Verdict:** ${review.verdict} · ${review.casesReviewed} cases reviewed\n\n${review.overallAssessment}`,
    '## Coverage gaps',
    gaps,
    '## Duplicates and overlap',
    bullets(review.duplicates.map((d) => `**${d.id}** ${d.kind}: ${d.caseIds.join(', ')}. ${d.explanation}`)),
    '## Clarity issues',
    bullets(review.clarityIssues.map((c) => `**${c.id}** (${c.severity}) ${c.caseId} · ${c.area}: ${c.problem} ("${c.quote}") Suggested fix: ${c.suggestedFix}`)),
    '## Recommendations',
    bullets(review.recommendations.map((r) => `**${r.id}** ${r.recommendation} (${r.relatedTo.join(', ')}) Why: ${r.why}`)),
    '## Questions',
    bullets(review.questions),
  );
}

export function bugReportToMarkdown(report) {
  const environment = report.environment.map((item) => `${item.label}: ${item.value}`);
  const expected = report.expectedResult.trim() === '' ? '_Not provided_' : report.expectedResult;
  return sections(
    `# ${report.title}`,
    `## Description\n${report.description}`,
    `## Preconditions\n${bullets(report.preconditions)}`,
    `## Steps to reproduce\n${numbered(report.stepsToReproduce, '_Not provided_')}`,
    `## Expected result\n${expected}`,
    `## Actual result\n${report.actualResult || '_Not provided_'}`,
    `## Environment\n${bullets(environment, '_Not provided_')}`,
    `## Suggested severity and priority\n- Severity: ${report.severity.value} (${report.severity.rationale})\n- Priority: ${report.priority.value} (${report.priority.rationale})`,
    report.missingInformation.length > 0
      ? `## Missing information\n${bullets(report.missingInformation.map((m) => `${m.field}: ${m.question}`))}`
      : '',
  );
}

// A file name like "bug-report-2026-12-10.md".
export function fileName(base, extension, date = new Date()) {
  return `${base}-${date.toISOString().slice(0, 10)}.${extension}`;
}
