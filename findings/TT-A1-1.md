Kind: bug
Severity: low
Rule: SPEC.md requires two pure functions.
Target: TT-1
Test: tests/attack/TT-1/TT-A1-1.test.mjs

# Formatting a slug changes the previous regular expression match

A caller can set a match with two captures before calling the slug maker. On an input with an internal separator
run, the slug maker's regular expression replacement overwrites the last match and the captures on RegExp.
The returned slug is correct, but the changed match state is observable by the caller after the function returns.
The test snapshots the captures before and immediately after the call.
