import type { Monaco } from "@monaco-editor/react";
import { rustCompletions, rustHover, rustSignature, type RustCompletionKind } from "./rustAssist";

let registered = false;

// The parts of Monaco's text model these providers use. Spelled out so the providers type-check
// whether or not the bundled Monaco typings resolve.
type Position = { lineNumber: number; column: number };
type Range = { startLineNumber: number; startColumn: number; endLineNumber: number; endColumn: number };
type Word = { word: string; startColumn: number; endColumn: number };
type TextModel = {
  getLineContent(lineNumber: number): string;
  getValue(): string;
  getValueInRange(range: Range): string;
  getWordUntilPosition(position: Position): Word;
  getWordAtPosition(position: Position): Word | null;
};

/** Adds completions, hovers and parameter hints to Monaco's built-in Rust highlighting.
 * Providers are global per language, so this runs once however many editors mount. */
export function registerRustAssist(monaco: Monaco) {
  if (registered) return;
  registered = true;
  const { CompletionItemKind, CompletionItemInsertTextRule } = monaco.languages;
  const kinds: Record<RustCompletionKind, number> = {
    function: CompletionItemKind.Function,
    method: CompletionItemKind.Method,
    struct: CompletionItemKind.Struct,
    enum: CompletionItemKind.Enum,
    trait: CompletionItemKind.Interface,
    type: CompletionItemKind.TypeParameter,
    const: CompletionItemKind.Constant,
    variable: CompletionItemKind.Variable,
    field: CompletionItemKind.Field,
    variant: CompletionItemKind.EnumMember,
    keyword: CompletionItemKind.Keyword,
    snippet: CompletionItemKind.Snippet,
    macro: CompletionItemKind.Function,
    module: CompletionItemKind.Module,
  };

  monaco.languages.registerCompletionItemProvider("rust", {
    triggerCharacters: [".", ":"],
    provideCompletionItems(model: TextModel, position: Position) {
      const before = model.getLineContent(position.lineNumber).slice(0, position.column - 1);
      // A single ":" (a type annotation) is not a path; wait for "::".
      if (before.endsWith(":") && !before.endsWith("::")) return { suggestions: [] };
      const word = model.getWordUntilPosition(position);
      const range = {
        startLineNumber: position.lineNumber,
        endLineNumber: position.lineNumber,
        startColumn: word.startColumn,
        endColumn: word.endColumn,
      };
      // A macro's label ends in "!", which isn't part of a word, so replace a typed "!" too.
      const typedMacro = /\w+!$/.exec(before);
      const bang = typedMacro ? { ...range, startColumn: position.column - typedMacro[0].length, endColumn: position.column } : range;
      const suggestions = rustCompletions(model.getValue(), before, position.lineNumber).map((item) => ({
        label: item.label,
        kind: kinds[item.kind],
        insertText: item.insertText,
        insertTextRules: item.snippet ? CompletionItemInsertTextRule.InsertAsSnippet : undefined,
        detail: item.detail,
        documentation: item.documentation ? { value: item.documentation } : undefined,
        sortText: `${item.rank}${item.label}`,
        range: item.kind === "macro" ? bang : range,
      }));
      return { suggestions };
    },
  });

  monaco.languages.registerHoverProvider("rust", {
    provideHover(model: TextModel, position: Position) {
      const word = model.getWordAtPosition(position);
      if (!word) return null;
      const line = model.getLineContent(position.lineNumber);
      const isMacro = line[word.endColumn - 1] === "!";
      const hover = rustHover(model.getValue(), isMacro ? `${word.word}!` : word.word);
      if (!hover) return null;
      return {
        range: { startLineNumber: position.lineNumber, endLineNumber: position.lineNumber, startColumn: word.startColumn, endColumn: word.endColumn },
        contents: [{ value: "```rust\n" + hover.signature + "\n```" }, ...(hover.doc ? [{ value: hover.doc }] : [])],
      };
    },
  });

  monaco.languages.registerSignatureHelpProvider("rust", {
    signatureHelpTriggerCharacters: ["(", ","],
    signatureHelpRetriggerCharacters: [","],
    provideSignatureHelp(model: TextModel, position: Position) {
      const before = model.getValueInRange({ startLineNumber: 1, startColumn: 1, endLineNumber: position.lineNumber, endColumn: position.column });
      const signature = rustSignature(model.getValue(), before);
      if (!signature) return null;
      return {
        value: {
          signatures: [
            {
              label: signature.label,
              documentation: signature.doc ? { value: signature.doc } : undefined,
              parameters: signature.params.map((param) => ({ label: param })),
            },
          ],
          activeSignature: 0,
          activeParameter: signature.activeParam,
        },
        dispose() {},
      };
    },
  });
}
