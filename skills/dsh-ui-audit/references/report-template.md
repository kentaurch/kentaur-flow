# DSH-compatible UI audit report template

Use only the QA evidence folder for saved screenshots/reports (`qa_evidence_write`
for text files; Playwright output directory for screenshots). Highest severity
first. No passwords/secrets anywhere. This template covers the supplied summary,
re-test and global-component sections plus DSH QA reporting requirements; it
does not invent legacy template sections that were not provided.

```text
UI AUDIT REPORT
Target URL: <url>
Run Mode: INITIAL AUDIT | RE-TEST
Operator: QA/EGM (egm, Elephant) with Tester (Goldfish) subagent(s)
Tested viewports: <list every size actually tested>
Login: needed yes/no; succeeded yes/no; authenticated routes tested or NOT TESTED
Routes tested: <count> (list route map or attach in evidence folder)
Features tested: <count / list>
Tool limitations / BLOCKED / NOT TESTED: <items or none>
Evidence folder: <configured QA evidence folder; relative file paths below>
Rule IDs applied: <T-#### / A-#### or none recorded>

1. SUMMARY
- Verdict/status: DSH gate word only (PASS | FAIL | BLOCKED | N/A | WAIVED)
  (Leader owns final sign-off; QA reports findings/recommendation)
- Issue counts: Critical <n> | High <n> | Medium <n> | Low <n>
- Global/shared component findings: <n> | Page-specific findings: <n>
- Mobile-specific defects: <n> | Desktop-specific defects: <n>
- Console/runtime errors observed: <n> | Functional failures: <n>
- Coverage gaps / NOT VERIFIED: <items>

2. RE-TEST VERIFICATION TABLE (include when a prior report exists)
Prior Issue ID | Route + Viewport | FIXED / PARTIALLY FIXED / STILL BROKEN | Verification notes

3. GLOBAL COMPONENT ISSUES (shared layout, navigation, design tokens, global emojis)
[Issue template repeated per finding]
- ID: <UI-G-###>
- Severity: Critical | High | Medium | Low
- Category: Zero-Emoji | AI-Slop | Token-Drift | Layout | Mobile-UX | Desktop-UX | Functional | Console | Accessibility | Performance | Copy
- Affected routes/viewports: <list>
- Evidence: route, viewport, selector/landmark, visible text, measured/computed value, console message or network status, screenshot/report relative path
- Expected vs actual: <text>
- Suggested custom SVG / fix direction (for UI findings; never implement in-run): <text>
- Rule IDs: <T-#### / A-####>

4. PAGE-SPECIFIC ISSUES
[Same Issue template repeated per finding, ID UI-P-###]

5. CONSOLE / NETWORK / FUNCTIONAL EVIDENCE
- Console errors: <route, viewport, exact message, triggering action, evidence path>
- Failed requests (4xx/5xx): <route, method/url pattern, status, evidence path>
- Feature verification: <feature, route, viewport, expected vs actual, result>

6. INTERACTIVE STATES, ACCESSIBILITY & PERFORMANCE
- Drawers/modals/dropdowns/tabs/accordions/popovers: <results>
- Keyboard/focus/ARIA/contrast/reduced-motion: <measured evidence or NOT VERIFIED>
- Loading/empty/error states: <results>
- LCP/layout-shift measurements: <measured values only or NOT VERIFIED>

7. EVIDENCE PATHS
- Screenshots: <relative paths inside QA evidence folder>
- Reports/manifest: <relative paths inside QA evidence folder>
- Retest/prior report compared: <relative path or none>

8. UNVERIFIED / NOT TESTED / RESIDUALS
- <item + reason (login unavailable, bot protection, tool limit, real-device claim, etc.)>
```
