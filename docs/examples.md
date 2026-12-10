# Examples

Sample inputs for each feature, and what a good result looks like. Each sample has a gap or a mistake on purpose, so you can see whether the assistant catches it instead of inventing an answer.

AI answers vary from run to run. Use the "Look for" lists to judge a result, not exact wording.

## Requirement Analyzer

**Requirement:**

```text
As a registered user, I want to reset my password via email so that I can regain access.
The reset link expires after 30 minutes. The new password must be strong.
```

**Look for:**

- Functional requirements for requesting a reset by email and for the 30-minute expiry, each with a quote.
- "must be strong" flagged as vague wording, with a question about the exact password rules.
- Readiness is "Ready with questions", not "Ready".
- No invented rules, such as a password length the requirement never states.

## Test Case Generator

**Requirement:**

```text
Users can reset their password from the login page. They enter their email and receive a reset link.
The link expires after 30 minutes. The new password must be 8 to 64 characters.
```

**Look for:**

- Boundary cases for 7, 8, 64 and 65 characters.
- A negative case for an expired link that is marked "needs clarification", because the requirement doesn't say what the user sees.
- Every case has all eight fields, and the expected results come from the requirement.

## Test Case Reviewer

**Test cases:**

```text
TC-01 Login with valid email and password
Steps: Open the login page. Enter a valid email and password. Click Login.
Expected: User is logged in and sees the dashboard.

TC-02 Login with wrong password
Steps: Open the login page. Enter a valid email and a wrong password. Click Login.
Expected: It works as expected.

TC-03 Login with valid credentials
Steps: Open the login page. Enter a valid email and password. Click Login.
Expected: User is logged in and sees the dashboard.
```

**Requirement:**

```text
Users log in with email and password. After 5 failed attempts the account is locked for 15 minutes.
```

**Look for:**

- TC-01 and TC-03 marked as a definite duplicate.
- TC-02's "It works as expected" flagged as a clarity issue, with a rewritten expected result.
- The lockout rule listed as a coverage gap, and the verdict "Rework needed".
- With the requirement box empty, coverage says "Not assessed".

## Bug Report Assistant

**What happened:**

```text
Logged in as a normal customer with 2 items in the cart.
Went to the cart, typed the coupon SAVE10 and clicked Apply. The total went down by 10%.
Then clicked Checkout and nothing happened. No error on the page.
The console shows: TypeError: Cannot read properties of undefined (reading 'total')
```

**Environment:**

```text
Chrome 131 on Windows 11, staging build 2.4.1
```

**Look for:**

- Three steps to reproduce, all from the notes, with none added.
- The expected result labeled "Inferred".
- The environment lists only Chrome 131, Windows 11 and the build.
- A question about how often it happens.

**Then try a vague report:** `The search page is broken.` The report should have no steps and no environment, and should ask for steps, the expected result, the actual result and the environment.
