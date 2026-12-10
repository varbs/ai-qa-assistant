import { AppError } from '../utils/AppError.js';

/**
 * Reads a JSON object from Claude's text answer, for requests that ask for JSON in
 * the prompt instead of a strict schema. Accepts a bare object or one inside a
 * ```json code fence. Anything else is a clear error, never a half-read result.
 */
export function parseJsonAnswer(text) {
  const raw = String(text ?? '').trim();
  const fenced = /^```(?:json)?\s*\n([\s\S]*?)\n?```$/i.exec(raw);
  let candidate = fenced ? fenced[1] : raw;

  if (!candidate.startsWith('{')) {
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    candidate = start !== -1 && end > start ? candidate.slice(start, end + 1) : '';
  }

  try {
    const data = JSON.parse(candidate);
    if (data && typeof data === 'object' && !Array.isArray(data)) return data;
  } catch {
    // handled below
  }
  throw new AppError(502, 'The AI returned an answer in an unexpected format. Please try again.', `invalid JSON: ${raw.slice(0, 200)}`);
}
