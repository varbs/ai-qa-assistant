// Notes a tester might write after seeing a bug. The steps are there,
// but the expected result is only implied and the frequency is not stated.
export const SAMPLE_BUG_NOTES = `Logged in as a normal customer with 2 items in the cart.
Went to the cart, typed the coupon SAVE10 and clicked Apply. The total went down by 10%.
Then clicked Checkout and nothing happened. No error on the page.
The console shows: TypeError: Cannot read properties of undefined (reading 'total')`;

export const SAMPLE_BUG_ENVIRONMENT = 'Chrome 131 on Windows 11, staging build 2.4.1';

// What a good AI answer looks like for the notes above.
export const sampleBugReport = {
  title: 'Checkout button does nothing after applying a coupon',
  description:
    'After a valid coupon is applied in the cart, clicking Checkout has no effect, so the customer cannot complete the order. A TypeError appears in the browser console.',
  preconditions: ['Logged in as a normal customer', '2 items in the cart'],
  stepsToReproduce: [
    'Go to the cart',
    'Type the coupon SAVE10 and click Apply',
    'Click Checkout',
  ],
  expectedResult: 'The checkout page opens with the discounted total.',
  expectedResultSource: 'Inferred',
  actualResult:
    "Nothing happens and no error is shown on the page. The console shows: TypeError: Cannot read properties of undefined (reading 'total')",
  environment: [
    { label: 'Browser', value: 'Chrome 131' },
    { label: 'OS', value: 'Windows 11' },
    { label: 'Build', value: 'staging build 2.4.1' },
  ],
  severity: {
    value: 'Critical',
    rationale: 'Customers who use a coupon cannot check out, and no workaround is described.',
    confidence: 'Medium',
  },
  priority: {
    value: 'High',
    rationale: 'Checkout is a core flow and coupons are common.',
    confidence: 'Medium',
  },
  missingInformation: [
    { field: 'Frequency', question: 'Does this happen every time, or only sometimes?' },
    { field: 'Expected result', question: 'Should Checkout open the checkout page with the discounted total?' },
  ],
  assumptions: ['The expected result was inferred from "nothing happened".'],
};

// A fresh copy, so one test can change it without affecting the others.
export function cloneBugReport() {
  return structuredClone(sampleBugReport);
}
