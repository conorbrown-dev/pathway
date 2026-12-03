import assert from "node:assert/strict";
import { test } from "node:test";
import { maskRustSource, rustCompletions, rustHover, rustSignature, rustSymbols, splitTopLevel } from "../src/rustAssist.ts";

const exercise = `use std::collections::HashMap;

/// A reading from one sensor.
#[derive(Debug, Clone)]
pub struct SensorReading {
    pub id: u32,
    /// Degrees Celsius.
    celsius: f64,
    tags: Vec<(String, u8)>,
}

enum Level {
    Low,
    High(u8),
}

impl SensorReading {
    /// Makes a reading.
    pub fn new(id: u32, celsius: f64) -> Self {
        SensorReading { id, celsius, tags: Vec::new() }
    }

    fn fahrenheit(&self) -> f64 {
        self.celsius * 9.0 / 5.0 + 32.0 // "not a string"
    }
}

/// Adds points, capped at 100.
fn add_points(total: u32, points: u32) -> u32 {
    let capped = (total + points).min(100);
    capped
}

fn midpoint<T: Into<f64>>(a: T, b: T) -> f64 {
    let text = "fn fake(x: i32)";
    (a.into() + b.into()) / 2.0
}

fn main() {
    let mut readings = Vec::new();
    for (index, value) in [1, 2].iter().enumerate() {
        readings.push(index + *value);
    }
}
`;

test("masking blanks comments and strings but keeps offsets", () => {
  const masked = maskRustSource(exercise);
  assert.equal(masked.length, exercise.length);
  assert.equal(masked.split("\n").length, exercise.split("\n").length);
  assert.doesNotMatch(masked, /not a string/);
  assert.doesNotMatch(masked, /fn fake/);
  assert.equal(maskRustSource(`let c = '{'; let s = r#"a "quoted" }"#; x`).includes("{"), false);
});

test("splitTopLevel keeps nested commas together", () => {
  assert.deepEqual(splitTopLevel("a: i32, b: Vec<(u8, u8)>, f: impl Fn(u8, u8) -> u8"), [
    "a: i32",
    "b: Vec<(u8, u8)>",
    "f: impl Fn(u8, u8) -> u8",
  ]);
});

test("reads the learner's functions, methods, types, fields and variables", () => {
  const symbols = rustSymbols(exercise);
  const find = (name: string, kind?: string) => symbols.find((symbol) => symbol.name === name && (!kind || symbol.kind === kind));

  const addPoints = find("add_points");
  assert.equal(addPoints?.kind, "function");
  assert.equal(addPoints?.detail, "fn add_points(total: u32, points: u32) -> u32");
  assert.equal(addPoints?.doc, "Adds points, capped at 100.");
  assert.equal(addPoints?.line, 29);
  assert.deepEqual(addPoints?.params, ["total: u32", "points: u32"]);

  assert.equal(find("midpoint")?.detail, "fn midpoint<T: Into<f64>>(a: T, b: T) -> f64");
  assert.equal(find("fake"), undefined, "a fn inside a string is not a symbol");

  const constructor = find("new", "method");
  assert.equal(constructor?.owner, "SensorReading");
  assert.equal(constructor?.takesSelf, false);
  assert.equal(constructor?.doc, "Makes a reading.");
  const method = find("fahrenheit");
  assert.equal(method?.owner, "SensorReading");
  assert.equal(method?.takesSelf, true);
  assert.deepEqual(method?.params, []);

  assert.equal(find("SensorReading", "struct")?.doc, "A reading from one sensor.");
  assert.equal(find("celsius", "field")?.detail, "celsius: f64");
  assert.equal(find("celsius", "field")?.doc, "Degrees Celsius.");
  assert.equal(find("celsius", "field")?.line, 8);
  assert.equal(find("tags", "field")?.detail, "tags: Vec<(String, u8)>");
  assert.equal(find("High", "variant")?.owner, "Level");

  assert.ok(find("capped", "variable"));
  assert.ok(find("readings", "variable"));
  assert.ok(find("index", "variable"));
  assert.ok(find("value", "variable"));
  assert.ok(find("total", "variable"), "parameters count as variables");
});

test("plain completions put the learner's code first and only offer variables declared above", () => {
  const items = rustCompletions(exercise, "    let x = ca", 33);
  const labels = items.map((item) => item.label);
  assert.ok(labels.includes("capped"));
  assert.ok(!labels.includes("readings"), "declared further down");
  const addPoints = items.find((item) => item.label === "add_points")!;
  assert.equal(addPoints.insertText, "add_points(${1:total}, ${2:points})");
  assert.equal(addPoints.snippet, true);
  assert.ok(addPoints.rank < items.find((item) => item.label === "println!")!.rank);
  assert.ok(labels.includes("match"));
  assert.ok(labels.includes("u32"));
  assert.equal(new Set(items.map((item) => `${item.kind}:${item.label}`)).size, items.length, "no duplicates");
});

test("after a dot, offers fields and methods", () => {
  const items = rustCompletions(exercise, "    self.", 25);
  const labels = items.map((item) => item.label);
  assert.ok(labels.includes("celsius"));
  assert.ok(labels.includes("fahrenheit"));
  assert.ok(labels.includes("iter"));
  assert.ok(!labels.includes("new"), "constructors don't take self");
  assert.ok(!labels.includes("match"));
  // A range or a float literal is not a method call.
  assert.ok(!rustCompletions(exercise, "for i in 0..", 40).some((item) => item.label === "iter"));
});

test("after Type::, offers associated functions and variants", () => {
  assert.deepEqual(
    rustCompletions(exercise, "    let r = SensorReading::", 40).filter((item) => item.rank === 0).map((item) => item.label),
    ["new"],
  );
  const level = rustCompletions(exercise, "    Level::", 40);
  assert.deepEqual(level.map((item) => item.label), ["Low", "High"]);
  assert.equal(level[1].insertText, "High(${1})");
  assert.ok(rustCompletions(exercise, "    let s = String::", 40).some((item) => item.label === "from"));
});

test("hover shows the signature and doc comment", () => {
  assert.deepEqual(rustHover(exercise, "add_points"), {
    signature: "fn add_points(total: u32, points: u32) -> u32",
    doc: "Adds points, capped at 100.",
  });
  assert.match(rustHover(exercise, "println")!.doc!, /newline/);
  assert.equal(rustHover(exercise, "nothing_here"), null);
});

test("parameter hints follow the argument the cursor is in", () => {
  const start = exercise.indexOf("fn main");
  const before = (call: string) => exercise.slice(0, start) + "fn main() {\n    " + call;
  assert.deepEqual(rustSignature(exercise, before("add_points(")), {
    label: "fn add_points(total: u32, points: u32) -> u32",
    params: ["total: u32", "points: u32"],
    activeParam: 0,
    doc: "Adds points, capped at 100.",
  });
  assert.equal(rustSignature(exercise, before("add_points(vec![1, 2].len() as u32, "))?.activeParam, 1);
  assert.equal(rustSignature(exercise, before("add_points(1, 2);\n    let y = 3"))?.activeParam ?? null, null);
  assert.equal(rustSignature(exercise, before('println!("{}", ')), null);
});
