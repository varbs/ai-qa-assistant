import { AppError } from '../utils/AppError.js';

// Checks one text field from a request body and returns it trimmed.
export function validateText(value, { fieldName, maxChars }) {
  if (typeof value !== 'string') {
    throw new AppError(400, `"${fieldName}" is required and must be text.`);
  }
  const text = value.trim();
  if (text.length === 0) {
    throw new AppError(400, `"${fieldName}" cannot be empty.`);
  }
  if (text.length > maxChars) {
    throw new AppError(
      400,
      `"${fieldName}" is too long (${text.length} characters). The limit is ${maxChars}.`
    );
  }
  return text;
}