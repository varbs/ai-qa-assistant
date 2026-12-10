export const SAMPLE_REQUIREMENT_TC =
  'Users can reset their password from the login page. They enter their email and receive a reset link. The link expires after 30 minutes. The new password must be 8 to 64 characters.';

function makeCase(overrides) {
  return {
    id: 'TC-001',
    scenario: 'Request a reset link with a registered email',
    type: 'Positive',
    technique: 'Use case',
    priority: 'High',
    priorityReason: 'Main flow of the feature',
    preconditions: ['A registered account exists'],
    testData: ['Email: a valid registered email'],
    steps: ['Open the login page', 'Click "Forgot password"', 'Enter the email', 'Submit'],
    expectedResult: 'A reset link email is sent to the address',
    sourceQuote: 'They enter their email and receive a reset link',
    needsClarification: false,
    clarificationNote: '',
    automationCandidate: true,
    ...overrides,
  };
}

export const sampleTestCases = {
  summary: 'Test cases for requesting a reset link, link expiry and new password length.',
  testCases: [
    makeCase(),
    makeCase({
      id: 'TC-002',
      scenario: 'Use the reset link after 30 minutes',
      type: 'Negative',
      technique: 'Boundary value analysis',
      steps: ['Request a reset link', 'Wait 31 minutes', 'Open the link'],
      expectedResult: 'UNSPECIFIED: the requirement does not say what the user sees for an expired link',
      sourceQuote: 'The link expires after 30 minutes',
      needsClarification: true,
      clarificationNote: 'Ask what message or page an expired link shows.',
    }),
    makeCase({
      id: 'TC-003',
      scenario: 'Set a new password of exactly 8 characters',
      type: 'Boundary',
      technique: 'Boundary value analysis',
      testData: ['Password: Abcdef1!'],
      steps: ['Open a valid reset link', 'Enter an 8 character password', 'Submit'],
      expectedResult: 'The new password is accepted',
      sourceQuote: 'The new password must be 8 to 64 characters',
    }),
  ],
  notCovered: ['Email content and sender, not described in the requirement'],
  assumptions: [],
  clarificationQuestions: ['What does the user see when the link has expired?'],
};

// Returns a deep copy so tests can change it safely.
export function cloneSample() {
  return structuredClone(sampleTestCases);
}