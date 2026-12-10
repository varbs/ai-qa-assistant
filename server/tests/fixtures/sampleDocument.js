// A small requirement document and a realistic AI analysis of it, for tests.
// Block ids (B1...) match what parseTextDocument + finalizeBlocks produce for SAMPLE_MARKDOWN.

export const SAMPLE_MARKDOWN = `# Login Feature Specification

## 1. Overview
This document describes sign-in for registered users on web, iOS and Android.

## 2. Functional requirements
- Users can log in with their email and password.
- Show an error message for invalid credentials.
- Lock the account after 5 failed attempts.

## 3. Acceptance criteria
| Input | Result |
|---|---|
| Valid email and password | Dashboard opens |
| Wrong password | Error message |

## 4. Security notes
Accounts are locked after 3 unsuccessful attempts.
`;

export const sampleDocumentAnalysis = {
  document_summary: {
    title: 'Login Feature Specification',
    purpose: 'Describe sign-in for registered users.',
    feature_overview: 'Email and password sign-in with error handling and account lockout.',
    key_functional_areas: ['Sign-in', 'Account lockout'],
  },
  features: [
    { id: 'F-1', name: 'Sign-in', group: 'Authentication', description: 'Registered users sign in with email and password.', source_ref: 'Overview', source_blocks: ['B3', 'B5'] },
    { id: 'F-2', name: 'Account lockout', group: 'Security', description: 'Accounts lock after repeated failed sign-ins.', source_ref: '2. Functional requirements', source_blocks: ['B5', 'B9'] },
  ],
  functional_requirements: [
    { id: 'FR-1', title: 'Sign in with email and password', description: 'Users can log in with their email and password.', feature_id: 'F-1', source_quote: 'Users can log in with their email and password.', source_ref: '2. Functional requirements', source_blocks: ['B5'] },
    { id: 'FR-2', title: 'Error for invalid credentials', description: 'An error message is shown for invalid credentials.', feature_id: 'F-1', source_quote: 'Show an error message for invalid credentials.', source_ref: '2. Functional requirements', source_blocks: ['B5'] },
    { id: 'FR-3', title: 'Lock account after failed attempts', description: 'The account locks after repeated failed attempts.', feature_id: 'F-2', source_quote: 'Lock the account after 5 failed attempts.', source_ref: '2. Functional requirements', source_blocks: ['B5'] },
  ],
  acceptance_criteria: [
    { id: 'AC-1', requirement_id: 'FR-1', origin: 'document', text: 'Valid email and password opens the dashboard.', given: 'a registered user', when: 'they enter a valid email and password', then: 'the dashboard opens', source_quote: 'Valid email and password | Dashboard opens', source_ref: '3. Acceptance criteria', source_blocks: ['B7'] },
    { id: 'AC-2', requirement_id: 'FR-2', origin: 'document', text: 'A wrong password shows an error message.', given: '', when: '', then: '', source_quote: 'Wrong password | Error message', source_ref: '3. Acceptance criteria', source_blocks: ['B7'] },
    { id: 'AC-3', requirement_id: 'FR-3', origin: 'ai_suggested', text: 'After the limit is reached, further sign-in attempts are refused.', given: '', when: '', then: '', source_quote: '', source_ref: '', source_blocks: [] },
  ],
  ambiguities: [
    { id: 'AMB-1', type: 'conflict', description: 'The lockout limit is 5 in one section and 3 in another.', source_quote: 'Accounts are locked after 3 unsuccessful attempts.', why_clarification_needed: 'The test data depends on the limit.', suggested_question: 'Is the lockout limit 3 or 5 failed attempts?', related_ids: ['FR-3'], source_ref: '2. Functional requirements; 4. Security notes', source_blocks: ['B5', 'B9'] },
  ],
  missing_information: [
    { id: 'MI-1', category: 'error handling', description: 'The wording of the invalid credentials message is not given.', why_it_matters: 'Testers cannot check the exact message.', suggested_question: 'What exact message should be shown?', related_ids: ['FR-2'] },
  ],
  risks: [
    { id: 'RISK-1', description: 'Lockout may trigger at the wrong count.', impact: 'Users locked out too early or attackers get extra attempts.', level: 'High', testing_focus: 'Boundary tests at 2, 3, 4, 5 and 6 attempts.', related_ids: ['FR-3', 'AMB-1'] },
  ],
  readiness: 'Ready with questions',
  assumptions: ['Failed attempts are counted per account, not per device.'],
};

// What the Paste Requirements form sends for the same login feature.
export const SAMPLE_PASTED_INPUT = {
  featureName: 'Login',
  title: 'User login',
  sourceType: 'User Story',
  requirementText: 'As a registered user, I want to log in with my email and password so that I can access my account.\n\n- Show an error message for invalid credentials.\n- Lock the account after 5 failed attempts.',
  acceptanceCriteria: ['Valid credentials open the dashboard.', 'Invalid credentials show an error.', ''],
  context: 'Web, iOS and Android share one authentication API.',
};

export function cloneDocumentAnalysis() {
  return structuredClone(sampleDocumentAnalysis);
}
