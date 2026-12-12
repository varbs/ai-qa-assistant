// A valid AI answer for POST /api/bug-reports/analyze. Tests clone and change it.
export const SAMPLE_BUG_ANALYSIS = {
  analysis: {
    summary: 'The Log in button stays disabled after valid credentials are entered.',
    category: { value: 'Functional', rationale: 'Sign-in does not work.' },
    severity: { value: 'High', rationale: 'Users cannot sign in.' },
    priority: { value: 'P1', rationale: 'Blocks every user.' },
    impact: 'Users cannot reach their account.',
    reproducibility: { value: 'Not stated', explanation: 'Try it several times and note how often it happens.' },
    missingInformation: [{ field: 'Frequency', question: 'Does it happen every time?' }],
    reasoning: 'Sign-in is a core flow and the notes say nothing happens.',
  },
  report: {
    title: 'Log in button stays disabled after entering valid credentials',
    description: 'On the login page the Log in button stays disabled.',
    preconditions: ['A registered account exists'],
    stepsToReproduce: ['Open the login page', 'Enter a valid email and password', 'Click Log in'],
    expectedResult: 'The user is signed in.',
    expectedResultSource: 'Inferred',
    actualResult: 'The Log in button stays disabled and nothing happens.',
    environment: [],
  },
  screenshot: {
    observations: [
      { attachment: 'login.png', kind: 'Error message', text: 'A red banner reads "Session expired (code 401)".', region: { found: true, x: 10, y: 5, width: 80, height: 10 } },
      { attachment: 'login.png', kind: 'Visual observation', text: 'The Log in button is grey.', region: { found: false, x: 0, y: 0, width: 0, height: 0 } },
    ],
    suspectedCauses: [{ cause: 'Form validation may not mark the fields as valid.', basis: 'The button is grey while both fields are filled.' }],
    suggestedTitle: 'Log in disabled with a "Session expired" banner',
    suggestedDescription: 'The login page shows a Session expired banner and the button stays grey.',
  },
  impactAnalysis: {
    affectedFeatures: ['Sign in'], relatedWorkflows: ['Password reset'], regressionAreas: ['Session handling'],
    regressionTests: ['Sign in with valid credentials'], dependencies: ['Auth service'],
  },
  ignoredInstructions: [],
};

export const cloneBugAnalysis = () => structuredClone(SAMPLE_BUG_ANALYSIS);

// Smallest valid files: a 1x1 PNG and a tiny PDF.
export const PNG_1X1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
export const TINY_PDF = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n');
