import { AppError } from '../utils/AppError.js';
import { quoteIsInText, claimsVerification } from './aiChecks.js';
import {
  BUG_CATEGORIES, BUG_SEVERITIES, BUG_PRIORITIES, REPRODUCIBILITY, OBSERVATION_KINDS, BUG_MISSING_FIELDS,
} from '../prompts/bugAnalysis.js';

const MAX_TITLE_CHARS = 120;
const STOP = new Set('the a an and or but to of in on at for with from by is are was were be been it this that then when after before into as i my we our you your user users click clicks clicked open opens opened page screen button'.split(' '));

function badFormat(details) {
  return new AppError(502, 'The AI returned the bug analysis in an unexpected format. Your input is kept. Please try again.', details);
}

const isStr = (v) => typeof v === 'string';
const isList = (v) => Array.isArray(v) && v.every(isStr);
const words = (text) => String(text).toLowerCase().match(/[a-z0-9][a-z0-9.%-]*/g)?.filter((w) => w.length > 1 && !STOP.has(w)) ?? [];

/**
 * True when most of the content words of `claim` appear in `source`.
 * Used to keep only steps and results that come from the tester or the screenshot.
 */
export function isGrounded(claim, source, threshold = 0.6) {
  const claimWords = words(claim);
  if (claimWords.length === 0) return true;
  const sourceWords = new Set(words(source));
  const stem = (w) => w.replace(/(ing|ed|es|s)$/, '');
  const sourceStems = new Set([...sourceWords].map(stem));
  const found = claimWords.filter((w) => sourceWords.has(w) || sourceStems.has(stem(w))).length;
  return found / claimWords.length >= threshold;
}

function checkShape(data) {
  const a = data?.analysis;
  const r = data?.report;
  const s = data?.screenshot;
  const i = data?.impactAnalysis;
  if (!a || !r || !s || !i) throw badFormat('missing analysis, report, screenshot or impactAnalysis');
  if (!isStr(a.summary) || !isStr(a.impact) || !isStr(a.reasoning)) throw badFormat('analysis text fields');
  if (!BUG_CATEGORIES.includes(a.category?.value)) throw badFormat('category');
  if (!BUG_SEVERITIES.includes(a.severity?.value)) throw badFormat('severity');
  if (!BUG_PRIORITIES.includes(a.priority?.value)) throw badFormat('priority');
  if (!REPRODUCIBILITY.includes(a.reproducibility?.value)) throw badFormat('reproducibility');
  if (!Array.isArray(a.missingInformation)) throw badFormat('missingInformation');
  for (const k of ['title', 'description', 'expectedResult', 'actualResult']) if (!isStr(r[k])) throw badFormat(`report.${k}`);
  if (!isList(r.preconditions) || !isList(r.stepsToReproduce) || !Array.isArray(r.environment)) throw badFormat('report lists');
  if (!Array.isArray(s.observations) || !Array.isArray(s.suspectedCauses)) throw badFormat('screenshot lists');
  for (const k of ['affectedFeatures', 'relatedWorkflows', 'regressionAreas', 'regressionTests', 'dependencies']) {
    if (!isList(i[k])) throw badFormat(`impactAnalysis.${k}`);
  }
}

function validRegion(region) {
  if (!region?.found) return null;
  const { x, y, width, height } = region;
  const nums = [x, y, width, height];
  if (!nums.every((n) => Number.isFinite(n) && n >= 0 && n <= 100) || width <= 0 || height <= 0 || x + width > 100.5 || y + height > 100.5) return null;
  return { x, y, width, height };
}

/**
 * Checks and cleans an AI bug analysis.
 * input: the tester's own input (description, platform, environment, preconditions, steps, attachments).
 * Returns { analysis, report, screenshot, impactAnalysis, ignoredInstructions, warnings }.
 * Throws a 502 when the answer can't be used, so the page can offer a retry.
 */
export function validateBugAnalysis(data, input) {
  checkShape(data);
  const warnings = [];
  const { analysis, report, screenshot, impactAnalysis } = data;
  const envText = Object.values(input.environment).join('\n');
  const userText = [input.description, input.preconditions, input.steps, input.platform, envText].join('\n');
  const names = input.attachments.map((a) => a.name);
  const imageNames = input.attachments.filter((a) => a.kind !== 'pdf').map((a) => a.name);

  // Screenshot observations: only for attached files; regions only when the model located them.
  const observations = names.length === 0 ? [] : screenshot.observations
    .filter((o) => isStr(o?.text) && o.text.trim() && OBSERVATION_KINDS.includes(o.kind))
    .map((o) => ({
      attachment: names.includes(o.attachment) ? o.attachment : names[0],
      kind: o.kind,
      text: o.text.trim(),
      region: imageNames.includes(o.attachment) ? validRegion(o.region) : null,
    }));
  if (names.length === 0 && screenshot.observations.length > 0) {
    warnings.push('The AI described a screenshot, but none was attached. Those observations were removed.');
  }
  const seenText = observations.map((o) => o.text).join('\n');
  const evidenceText = `${userText}\n${seenText}`;

  const missing = analysis.missingInformation
    .filter((m) => isStr(m?.question) && m.question.trim())
    .map((m) => ({ field: BUG_MISSING_FIELDS.includes(m.field) ? m.field : 'Other', question: m.question.trim() }));
  const ask = (field, question) => {
    if (!missing.some((m) => m.field === field)) missing.push({ field, question });
  };

  // Steps must come from the tester, never from the AI.
  const steps = report.stepsToReproduce.map((s) => s.trim()).filter(Boolean);
  const keptSteps = steps.filter((s) => isGrounded(s, userText));
  if (keptSteps.length < steps.length) {
    warnings.push(`${steps.length - keptSteps.length} reproduction step(s) were not in your input and were removed.`);
  }
  if (keptSteps.length === 0) ask('Steps to reproduce', 'What exact steps lead to the problem, starting from where the user begins?');

  // The actual result must be something the tester wrote or the screenshot shows.
  let actualResult = report.actualResult.trim();
  if (actualResult && !isGrounded(actualResult, evidenceText, 0.5)) {
    warnings.push('The actual result was not in your input or the screenshot, so it was removed.');
    actualResult = '';
  }
  if (!actualResult) ask('Actual result', 'What exactly happened? Include any error message word for word.');

  let expectedResult = report.expectedResult.trim();
  let expectedResultSource = ['Stated', 'Inferred', 'Not provided'].includes(report.expectedResultSource) ? report.expectedResultSource : 'Inferred';
  if (!expectedResult) expectedResultSource = 'Not provided';
  if (expectedResultSource === 'Stated' && !isGrounded(expectedResult, userText, 0.5)) expectedResultSource = 'Inferred';
  if (expectedResultSource === 'Not provided') {
    expectedResult = '';
    ask('Expected result', 'What should have happened instead?');
  }

  // Environment: the tester's own fields, plus details visible in a screenshot. Nothing guessed.
  const labels = { browser: 'Browser', os: 'Operating system', device: 'Device', appVersion: 'App version', build: 'Build number' };
  const environment = [
    ...(input.platform ? [{ label: 'Platform', value: input.platform, from: 'input' }] : []),
    ...Object.entries(input.environment).filter(([, v]) => v).map(([k, v]) => ({ label: labels[k], value: v, from: 'input' })),
  ];
  for (const item of report.environment) {
    if (!isStr(item?.value) || !item.value.trim()) continue;
    if (environment.some((e) => e.value.toLowerCase() === item.value.trim().toLowerCase())) continue;
    if (quoteIsInText(item.value, seenText)) {
      environment.push({ label: String(item.label || 'Detail'), value: item.value.trim(), from: 'screenshot' });
    } else if (!quoteIsInText(item.value, userText)) {
      warnings.push(`Environment "${item.label}: ${item.value}" was not in your input or a screenshot, so it was removed.`);
    }
  }
  if (!Object.values(input.environment).some(Boolean)) {
    ask('Environment', 'Which browser or app version, operating system and device was this on?');
  }

  // Preconditions: keep only those backed by the tester's text.
  const preconditions = report.preconditions.map((p) => p.trim()).filter((p) => p && isGrounded(p, userText, 0.5));
  if (preconditions.length < report.preconditions.filter((p) => p.trim()).length) {
    warnings.push('Some preconditions were not in your input and were removed.');
  }

  const suspectedCauses = names.length === 0 ? [] : screenshot.suspectedCauses
    .filter((c) => isStr(c?.cause) && c.cause.trim())
    .map((c) => ({ cause: c.cause.trim(), basis: isStr(c.basis) ? c.basis.trim() : '' }));
  if (suspectedCauses.some((c) => /\b(the root cause is|is definitely|is caused by)\b/i.test(c.cause))) {
    warnings.push('A possible cause is worded as certain. It is only a guess from the screenshot.');
  }
  if (claimsVerification({ ...data, ignoredInstructions: [] })) {
    warnings.push('The AI used words like "verified" or "tested". Nothing was run or reproduced.');
  }

  const title = report.title.trim();
  if (title.length > MAX_TITLE_CHARS) warnings.push(`The title is ${title.length} characters. Shorten it to ${MAX_TITLE_CHARS} or less.`);

  const ignoredInstructions = isList(data.ignoredInstructions) ? data.ignoredInstructions.filter((t) => t.trim()) : [];

  return {
    analysis: {
      summary: analysis.summary.trim(),
      category: { value: analysis.category.value, rationale: String(analysis.category.rationale ?? '') },
      severity: { value: analysis.severity.value, rationale: String(analysis.severity.rationale ?? '') },
      priority: { value: analysis.priority.value, rationale: String(analysis.priority.rationale ?? '') },
      impact: analysis.impact.trim(),
      reproducibility: { value: analysis.reproducibility.value, explanation: String(analysis.reproducibility.explanation ?? '') },
      missingInformation: missing,
      reasoning: analysis.reasoning.trim(),
    },
    report: {
      title, description: report.description.trim(), preconditions, stepsToReproduce: keptSteps,
      expectedResult, expectedResultSource, actualResult, environment,
    },
    screenshot: {
      observations,
      suspectedCauses,
      suggestedTitle: names.length ? String(screenshot.suggestedTitle ?? '').trim() : '',
      suggestedDescription: names.length ? String(screenshot.suggestedDescription ?? '').trim() : '',
    },
    impactAnalysis,
    ignoredInstructions,
    warnings,
  };
}
