import assert from "node:assert/strict";
import { test } from "node:test";
import { markerRanges, problemCount, type LiveDiagnostic } from "../src/liveDiagnostics.ts";

function diagnostic(overrides: Partial<LiveDiagnostic>): LiveDiagnostic {
  return { severity: "error", message: "mismatched types", line: 1, column: 1, endLine: 1, endColumn: 2, ...overrides };
}

const code = "fn add_points(a: i32, b: i32) -> i32 {\n    a + b as i64\n}\n";

test("a diagnostic with a span marks exactly that span", () => {
  const [range] = markerRanges([diagnostic({ line: 2, column: 5, endLine: 2, endColumn: 17 })], code);
  assert.deepEqual(
    { startLineNumber: range.startLineNumber, startColumn: range.startColumn, endLineNumber: range.endLineNumber, endColumn: range.endColumn },
    { startLineNumber: 2, startColumn: 5, endLineNumber: 2, endColumn: 17 },
  );
});

test("a diagnostic with only a line marks the line's text after its indent", () => {
  const [range] = markerRanges([diagnostic({ line: 2, column: null, endLine: null, endColumn: null })], code);
  assert.equal(range.startColumn, 5);
  assert.equal(range.endColumn, "    a + b as i64".length + 1);
});

test("a zero-width span still gets a visible marker", () => {
  const [range] = markerRanges([diagnostic({ line: 3, column: 2, endLine: 3, endColumn: 2 })], code);
  assert.equal(range.endColumn, 3);
});

test("diagnostics without a line, or past the end of the code, get no marker", () => {
  assert.deepEqual(markerRanges([diagnostic({ line: null, column: null }), diagnostic({ line: 40 })], code), []);
});

test("an end line past the code is clamped to its last line", () => {
  const [range] = markerRanges([diagnostic({ line: 3, column: 1, endLine: 9, endColumn: 4 })], code);
  assert.equal(range.endLineNumber, code.split("\n").length);
});

test("problem counts read naturally", () => {
  assert.equal(problemCount([]), null);
  assert.equal(problemCount([diagnostic({})]), "1 error");
  assert.equal(problemCount([diagnostic({}), diagnostic({}), diagnostic({ severity: "warning" })]), "2 errors, 1 warning");
  assert.equal(problemCount([diagnostic({ severity: "warning" }), diagnostic({ severity: "warning" })]), "2 warnings");
});
