// Small reusable checks for AI answers. Every feature can use these.

// Lowercase and squash spaces and quote marks so small formatting differences don't matter.
export function normalize(text) {
  return String(text).toLowerCase().replace(/[\s"'“”‘’]+/g, ' ').trim();
}

// True if the quote really appears in the original text.
export function quoteIsInText(quote, text) {
  return Boolean(quote) && normalize(text).includes(normalize(quote));
}

// True if the AI claims something was verified or tested. It never ran anything.
export function claimsVerification(value) {
  return /\b(verified|has been tested|tests? passed)\b/i.test(JSON.stringify(value));
}