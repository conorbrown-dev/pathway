import assert from "node:assert/strict";
import { test } from "node:test";
import {
  availableLessonSlugs,
  readReferenceMode,
  referenceModeStorageKey,
  saveReferenceMode,
} from "../src/referenceMode.ts";

const lessons = ["first", "second", "third", "fourth"];

test("normal mode opens the first lesson and the one after each completed lesson", () => {
  assert.deepEqual([...availableLessonSlugs(lessons, [], false)], ["first"]);
  assert.deepEqual([...availableLessonSlugs(lessons, ["first"], false)], ["first", "second"]);
  assert.deepEqual([...availableLessonSlugs(lessons, ["second"], false)], ["first", "third"]);
});

test("reference mode opens every lesson without completing any", () => {
  const completed: string[] = [];
  assert.deepEqual([...availableLessonSlugs(lessons, completed, true)], lessons);
  assert.deepEqual(completed, []);
});

test("switching reference mode off returns to the learner's real progress", () => {
  const completed = ["first"];
  availableLessonSlugs(lessons, completed, true);
  assert.deepEqual([...availableLessonSlugs(lessons, completed, false)], ["first", "second"]);
});

test("the setting is saved and read back from storage, off by default", () => {
  const values = new Map<string, string>();
  const store = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  };
  assert.equal(readReferenceMode(store), false);
  saveReferenceMode(store, true);
  assert.equal(values.get(referenceModeStorageKey), "true");
  assert.equal(readReferenceMode(store), true);
  saveReferenceMode(store, false);
  assert.equal(readReferenceMode(store), false);
});
