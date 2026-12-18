// All settings in one place. Values come from .env (loaded by Node's --env-file flag).
export const config = {
  port: process.env.PORT || 3001,
  claude: {
    // Which Claude model to use. Change it in .env, not in the code.
    model: process.env.CLAUDE_MODEL || 'claude-opus-5-5',
    // Upper limit on how many tokens Claude may write in one answer
    // (its hidden reasoning counts too). This caps the cost of a single call.
    maxTokens: Number(process.env.CLAUDE_MAX_TOKENS) || 16000,
    // The Test Case Generator may need more: a batch of assessed scenarios gets one or two
    // detailed cases each. Only as much as a request needs is asked for (see tokensFor).
    generatorMaxTokens: Number(process.env.CLAUDE_GENERATOR_MAX_TOKENS) || 32000,
  },
  // Longest text a user may send us, in characters.
  maxInputChars: 10000,
  // Uploaded requirement documents. Files are kept in memory only and never saved.
  documents: {
    maxFileBytes: 10 * 1024 * 1024, // 10 MB
    // Most extracted text we send to Claude in one analysis (about 15,000 tokens).
    maxChars: 60000,
    // A whole document needs a longer answer than one pasted requirement.
    maxOutputTokens: Number(process.env.CLAUDE_DOCUMENT_MAX_TOKENS) || 32000,
  },
};

// US$ per 1 million tokens. Check https://claude.com/pricing for current prices.
export const PRICES_PER_MILLION_TOKENS = {
  'claude-opus-5-5': { input: 4, output: 20 },
  'claude-sonnet-5-5': { input: 2, output: 10 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5 },
};