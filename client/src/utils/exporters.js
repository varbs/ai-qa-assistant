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
    tc.basedOnAssumption ? `**Based on an assumption:** ${tc.assumption}` : '',
    tc.requirementIds?.length || tc.criteriaIds?.length
      ? `**Traces to:** ${[...(tc.requirementIds ?? []), ...(tc.criteriaIds ?? [])].join(', ')}` : '',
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
    ...(data.assumptions?.length ? ['## Assumptions made by the AI', bullets(data.assumptions)] : []),
  );
}

// Spreadsheet cells: wrap in quotes and double any quote inside, so commas and line
// breaks stay in one cell. A cell that starts with = + - @, a tab or a carriage return
// could run as a formula in Excel or Sheets, so it gets a ' in front.
export function csvCell(value) {
  let text = Array.isArray(value) ? value.join('\n') : String(value ?? '');
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

/**
 * One row per case, with the tester's edits. sourceRefs (optional) maps a requirement
 * or criterion id to where it is in the source document, such as "p.2 · Login".
 */
export function testCasesToCsv(testCases, { sourceRefs = {} } = {}) {
  const header = ['Test Case ID', 'Test Scenario', 'Preconditions', 'Test Steps', 'Test Data',
    'Expected Result', 'Test Type', 'Priority', 'Needs Clarification', 'Based on Assumption',
    'Requirement IDs', 'Criteria IDs', 'Source'];
  // Cases from the Automation Assessment add their approach and the two kinds of checks.
  const assessed = testCases.some((tc) => tc.testingApproach);
  if (assessed) header.push('Scenario ID', 'Testing Approach', 'Automation Level', 'Intended for Automation', 'Automated Checks', 'Human Validation');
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
    tc.basedOnAssumption ? `Yes: ${tc.assumption}` : 'No',
    (tc.requirementIds ?? []).join(', '),
    (tc.criteriaIds ?? []).join(', '),
    [...new Set([...(tc.requirementIds ?? []), ...(tc.criteriaIds ?? [])].map((id) => sourceRefs[id]).filter(Boolean))].join('; '),
    ...(assessed ? [
      tc.scenarioId ?? '', tc.testingApproach ?? '', tc.automationLevel ?? '',
      tc.testingApproach ? (tc.testingApproach === 'Manual' ? 'No' : 'Yes') : '',
      tc.automatedChecks ?? [], tc.humanValidation ?? [],
    ] : []),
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

// Document-based analysis. Every finding keeps its source reference.
function withSource(item) {
  return item.source_ref ? ` _(source: ${item.source_ref})_` : ''
}

function criterionText(c) {
  if (c.given || c.when || c.then) {
    return [c.given && `Given ${c.given}`, c.when && `when ${c.when}`, c.then && `then ${c.then}`].filter(Boolean).join(', ')
  }
  return c.text
}

export function documentAnalysisToMarkdown(analysis, fileName) {
  const s = analysis.document_summary
  return sections(
    `# Requirement analysis: ${fileName}`,
    NOTE,
    s.title && `**Title:** ${s.title}`,
    analysis.readiness && `**Readiness:** ${analysis.readiness}`,
    `**Purpose:** ${s.purpose}\n\n${s.feature_overview}`,
    '**Key functional areas**',
    bullets(s.key_functional_areas),
    '## Features',
    bullets(analysis.features.map((f) => `**${f.id}** ${f.name}${f.group ? ` [${f.group}]` : ''}: ${f.description}${withSource(f)}`)),
    '## Functional requirements',
    bullets(analysis.functional_requirements.map((r) => `**${r.id}** ${r.title} (${r.feature_id || 'no feature'}): ${r.description}${withSource(r)}`)),
    '## Acceptance criteria',
    bullets(analysis.acceptance_criteria.map((c) => `**${c.id}** ${c.origin === 'ai_suggested' ? '[AI-suggested, not in the document] ' : ''}${criterionText(c)} → ${c.requirement_id || 'no requirement'}${withSource(c)}`)),
    '## Ambiguities',
    bullets(analysis.ambiguities.map((a) => `**${a.id}** [${a.type}] ${a.description} Why: ${a.why_clarification_needed} Ask: ${a.suggested_question}${withSource(a)}`)),
    '## Missing information',
    bullets(analysis.missing_information.map((m) => `**${m.id}** [${m.category}] ${m.description} Ask: ${m.suggested_question}`)),
    '## Risk assessment',
    bullets(analysis.risks.map((r) => `**${r.id}** (${r.level}) ${r.description} Impact: ${r.impact} Test focus: ${r.testing_focus}`)),
    '## Assumptions made by the AI (not confirmed)',
    bullets(analysis.assumptions ?? []),
  )
}
