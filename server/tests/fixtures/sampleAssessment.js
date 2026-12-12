// A realistic automation assessment of SAMPLE_MARKDOWN, for tests. One scenario per approach,
// one AI-suggested scenario, and one with missing (conflicting) information.
export const sampleAssessment = {
  strategySummary: 'Automate the deterministic sign-in and error checks. Keep the wording of the error message human-reviewed. Confirm the lockout limit before automating it.',
  scenarios: [
    {
      id: 'S-1', requirementRefs: ['FR-1', 'AC-1'], sourceQuote: 'Users can log in with their email and password.', aiSuggested: false,
      scenario: 'Valid email and password open the dashboard', approach: 'Automation', feasibility: 'High', priority: 'High',
      priorityReason: 'Sign-in blocks every other feature and runs in every regression cycle.', level: 'UI',
      reasoning: 'Deterministic input and an exact expected result.', humanIntervention: [], preconditions: ['A registered account exists'],
      limitations: ['Needs a stable test account'], missingInfo: [],
    },
    {
      id: 'S-2', requirementRefs: ['FR-2'], sourceQuote: 'Show an error message for invalid credentials.', aiSuggested: false,
      scenario: 'Wrong password shows an error that a user understands', approach: 'Hybrid', feasibility: 'Medium', priority: 'Medium',
      priorityReason: 'Common user mistake; affects support load.', level: 'UI',
      reasoning: 'A script can assert that an error appears; a person judges whether its wording is clear.',
      humanIntervention: ['Read the message and judge whether the next step is obvious'], preconditions: ['A registered account exists'],
      limitations: ['The message wording is not defined, so a script cannot assert exact text'], missingInfo: ['What should the error message say?'],
    },
    {
      id: 'S-3', requirementRefs: ['FR-3'], sourceQuote: 'Lock the account after 5 failed attempts.', aiSuggested: false,
      scenario: 'Account locks after repeated failed attempts', approach: 'Automation', feasibility: 'Medium', priority: 'High',
      priorityReason: 'Security rule with a boundary.', level: 'Integration',
      reasoning: 'Repeatable, but the limit conflicts in the document.', humanIntervention: [], preconditions: [],
      limitations: ['Lockout may need a way to reset the account between runs'],
      missingInfo: ['The document says 5 attempts in section 2 and 3 in section 4. Which is correct?'],
    },
    {
      id: 'S-4', requirementRefs: ['FR-1'], sourceQuote: '', aiSuggested: true,
      scenario: 'Exploratory sign-in on web, iOS and Android', approach: 'Manual', feasibility: 'Low', priority: 'Low',
      priorityReason: 'Finds unexpected issues but runs rarely.', level: 'Not Recommended',
      reasoning: 'Exploratory testing needs human observation.', humanIntervention: ['Explore sign-in on each platform and note anything unexpected'],
      preconditions: [], limitations: ['Not repeatable by design'], missingInfo: [],
    },
  ],
};

export function cloneAssessment() {
  return structuredClone(sampleAssessment);
}
