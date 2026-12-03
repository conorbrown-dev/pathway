/** One compiler diagnostic from /api/submissions/check. Lines and columns are 1-based. */
export type LiveDiagnostic = {
  severity: "error" | "warning";
  message: string;
  /** Null when the problem is about the code as a whole (a function the checks need is missing). */
  line: number | null;
  /** Null when only the line is known: the whole line is marked. */
  column: number | null;
  endLine: number | null;
  endColumn: number | null;
};

/** Monaco marker ranges for diagnostics that have a line. A line without a column marks the line's text. */
export function markerRanges(diagnostics: LiveDiagnostic[], code: string) {
  const lines = code.split("\n");
  return diagnostics
    .filter((diagnostic) => diagnostic.line !== null && diagnostic.line >= 1 && diagnostic.line <= lines.length)
    .map((diagnostic) => {
      const line = diagnostic.line!;
      const text = lines[line - 1] ?? "";
      if (diagnostic.column === null) {
        const indent = text.length - text.trimStart().length;
        return { diagnostic, startLineNumber: line, startColumn: indent + 1, endLineNumber: line, endColumn: Math.max(text.length + 1, indent + 2) };
      }
      const endLine = Math.min(Math.max(diagnostic.endLine ?? line, line), lines.length);
      let endColumn = diagnostic.endColumn ?? diagnostic.column + 1;
      // A zero-width span (an unclosed delimiter, say) still needs a visible squiggle.
      if (endLine === line && endColumn <= diagnostic.column) endColumn = diagnostic.column + 1;
      return { diagnostic, startLineNumber: line, startColumn: diagnostic.column, endLineNumber: endLine, endColumn };
    });
}

/** "2 errors, 1 warning", or null when there are none. */
export function problemCount(diagnostics: LiveDiagnostic[]) {
  const errors = diagnostics.filter((diagnostic) => diagnostic.severity === "error").length;
  const warnings = diagnostics.length - errors;
  const parts = [
    errors ? `${errors} ${errors === 1 ? "error" : "errors"}` : "",
    warnings ? `${warnings} ${warnings === 1 ? "warning" : "warnings"}` : "",
  ].filter(Boolean);
  return parts.length ? parts.join(", ") : null;
}
