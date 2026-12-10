import Anthropic from '@anthropic-ai/sdk';
import { config, PRICES_PER_MILLION_TOKENS } from '../config.js';
import { AppError } from '../utils/AppError.js';

// This is the ONLY file in the project that talks to the Claude API.

let sdkClient = null;

function getSdkClient() {
  if (!process.env.ANTHROPIC_API_KEY) {
    throw new AppError(500, 'The AI service is not configured on the server.', 'ANTHROPIC_API_KEY is missing from server/.env');
  }
  // Created once, on first use. The SDK reads ANTHROPIC_API_KEY from process.env itself.
  if (!sdkClient) {
    sdkClient = new Anthropic();
  }
  return sdkClient;
}

export function estimateCostUsd(model, inputTokens, outputTokens) {
  const price = PRICES_PER_MILLION_TOKENS[model];
  if (!price) return null; // unknown model: we don't guess a price
  const cost = (inputTokens * price.input + outputTokens * price.output) / 1_000_000;
  return Number(cost.toFixed(6));
}

// Turns SDK errors into errors that are safe and useful to show the user.
function toAppError(err) {
  if (err instanceof AppError) return err;
  if (err instanceof Anthropic.AuthenticationError) {
    return new AppError(502, 'The AI service rejected our API key.', err.message);
  }
  if (err instanceof Anthropic.RateLimitError) {
    return new AppError(429, 'The AI service is busy or the spend limit was reached. Please wait a minute and try again.', err.message);
  }
  if (err instanceof Anthropic.APIConnectionError) {
    return new AppError(503, 'Could not reach the AI service. Check your internet connection.', err.message);
  }
  if (err instanceof Anthropic.APIError) {
    return new AppError(502, 'The AI service returned an error. Please try again.', `${err.status} ${err.message}`);
  }
  return new AppError(500, 'Unexpected error while calling the AI service.', err?.message);
}

/**
 * Sends one request to Claude and returns the answer plus token usage.
 * @param {object} options
 * @param {string} options.system      The system prompt: rules for Claude.
 * @param {string} options.userMessage The user prompt: the tester's text.
 * @param {'low'|'medium'|'high'} [options.effort] How hard Claude should think.
 * @param {object} [options.jsonSchema] If given, Claude must answer with JSON matching it.
 * @param {object} [options.client]    Only used by tests to pass a fake SDK client.
 */
export async function askClaude({ system, userMessage, effort = 'medium', jsonSchema, client }) {
  try {
    const anthropic = client ?? getSdkClient();

    const response = await anthropic.beta.messages.create({
      model: config.claude.model,
      max_tokens: config.claude.maxTokens,
      system,
      messages: [{ role: 'user', content: userMessage }],
      output_config: jsonSchema
        ? { effort, format: { type: 'json_schema', schema: jsonSchema } }
        : { effort },
      // If the model declines a request for safety reasons, the API retries it
      // on a suitable fallback model inside the same call.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
    });

    if (response.stop_reason === 'refusal') {
      throw new AppError(422, 'The AI declined to answer this request. Try rephrasing it.', response.stop_details?.explanation);
    }

    // The answer is a list of blocks. We only want the text blocks.
    const text = response.content
      .filter((block) => block.type === 'text')
      .map((block) => block.text)
      .join('\n')
      .trim();

    // With a schema, the text is JSON. Turn it into a JavaScript object.
    let data = null;
    if (jsonSchema) {
      if (response.stop_reason === 'max_tokens') {
        throw new AppError(502, 'The AI answer was too long and got cut off. Try a shorter input.', 'stop_reason=max_tokens');
      }
      try {
        data = JSON.parse(text);
      } catch {
        throw new AppError(502, 'The AI returned an answer in an unexpected format. Please try again.', `invalid JSON: ${text.slice(0, 200)}`);
      }
    }

    const inputTokens = response.usage.input_tokens;
    const outputTokens = response.usage.output_tokens;
    const estimatedCostUsd = estimateCostUsd(config.claude.model, inputTokens, outputTokens);

    console.log(`[claude] model=${response.model} in=${inputTokens} out=${outputTokens} cost~$${estimatedCostUsd}`);

    return {
      text,
      data, // the parsed JSON object, or null when no schema was used
      model: response.model,
      stopReason: response.stop_reason, // "max_tokens" means the answer was cut off
      usage: { inputTokens, outputTokens },
      estimatedCostUsd,
    };
  } catch (err) {
    throw toAppError(err);
  }
}