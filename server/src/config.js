// All settings in one place. Values come from .env (loaded by Node's --env-file flag).
export const config = {
  port: process.env.PORT || 3001,
  claude: {
    // Which Claude model to use. Change it in .env, not in the code.
    model: process.env.CLAUDE_MODEL || 'claude-opus-5-5',
    // Upper limit on how many tokens Claude may write in one answer
    // (its hidden reasoning counts too). This caps the cost of a single call.
    maxTokens: Number(process.env.CLAUDE_MAX_TOKENS) || 16000,
  },
  // Longest text a user may send us, in characters.
  maxInputChars: 10000,
};

// US$ per 1 million tokens. Check https://claude.com/pricing for current prices.
export const PRICES_PER_MILLION_TOKENS = {
  'claude-opus-5-5': { input: 4, output: 20 },
  'claude-sonnet-5-5': { input: 2, output: 10 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5 },
};