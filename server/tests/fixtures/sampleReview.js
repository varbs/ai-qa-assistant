// Test cases a tester might paste in. They have problems on purpose.
export const SAMPLE_TEST_CASES = `TC-01 Login with valid email and password
Steps: Open the login page. Enter a valid email and password. Click Login.
Expected: User is logged in and sees the dashboard.

TC-02 Login with wrong password
Steps: Open the login page. Enter a valid email and a wrong password. Click Login.
Expected: It works as expected.

TC-03 Login with valid credentials
Steps: Open the login page. Enter a valid email and password. Click Login.
Expected: User is logged in and sees the dashboard.`;

export const SAMPLE_REQUIREMENT_REVIEW =
  'Users log in with email and password. After 5 failed attempts the account is locked for 15 minutes.';

export const sampleReview = {
  verdict: 'Rework needed',
  overallAssessment: 'Three cases cover the main login flow. The lockout rule is not tested and one expected result is vague.',
  casesReviewed: 3,
  coverageGaps: [
    {
      id: 'GAP-1',
      requirementQuote: 'After 5 failed attempts the account is locked for 15 minutes',
      missingScenario: 'No case checks the lockout after 5 failed attempts, or that 4 failed attempts do not lock.',
      severity: 'Major',
      why: 'Lockout is a security rule with a boundary at 5 attempts.',
    },
  ],
  duplicates: [
    {
      id: 'DUP-1',
      caseIds: ['TC-01', 'TC-03'],
      kind: 'Definite duplicate',
      explanation: 'Same steps and same expected result.',
    },
  ],
  clarityIssues: [
    {
      id: 'CI-1',
      caseId: 'TC-02',
      area: 'Expected result',
      severity: 'Minor',
      quote: 'It works as expected',
      problem: 'The expected result is not observable.',
      suggestedFix: 'An error message is shown and the user stays on the login page.',
    },
  ],
  recommendations: [
    { id: 'REC-1', relatedTo: ['GAP-1'], recommendation: 'Add cases for 4 and 5 failed attempts.', why: 'Covers the lockout boundary.' },
    { id: 'REC-2', relatedTo: ['DUP-1'], recommendation: 'Remove TC-03.', why: 'It repeats TC-01.' },
  ],
  questions: ['What message does a locked user see?'],
};

// Returns a deep copy so tests can change it safely.
export function cloneReview() {
  return structuredClone(sampleReview);
}