// A realistic analysis, used by tests instead of calling Claude.
export const SAMPLE_REQUIREMENT =
  'As a registered user, I want to reset my password via email so that I can regain access. ' +
  'The reset link expires after 30 minutes. The new password must be strong.';

export const sampleAnalysis = {
  summary: 'Registered users can reset a forgotten password through an emailed link.',
  readiness: 'Ready with questions',
  functionalRequirements: [
    { id: 'FR-1', description: 'User can request a password reset by email.', sourceQuote: 'I want to reset my password via email' },
    { id: 'FR-2', description: 'The reset link expires after 30 minutes.', sourceQuote: 'The reset link expires after 30 minutes.' },
  ],
  acceptanceCriteria: [],
  ambiguities: [
    { id: 'AMB-1', category: 'vague wording', sourceQuote: 'strong', problem: 'Password strength rules are not defined.', relatedTo: 'FR-1' },
    { id: 'AMB-2', category: 'missing rule', sourceQuote: '', problem: 'No message is defined for unregistered emails.', relatedTo: 'FR-1' },
  ],
  risks: [
    { id: 'RISK-1', description: 'Expired links might still work.', level: 'High', testingFocus: 'Link use at 29, 30 and 31 minutes.' },
  ],
  clarificationQuestions: [
    { id: 'Q-1', question: 'What makes a password "strong"?', whyItMatters: 'Needed to write validation tests.', relatedTo: 'AMB-1' },
  ],
  assumptions: [],
};