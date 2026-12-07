// Reference mode lets a learner open any lesson without passing the exercises or mastery
// checks that normally unlock the next one. It only removes the locks: it never marks a
// lesson complete, so switching it off returns the learner to their real progress.

export const referenceModeStorageKey = "pathway-reference-mode";

type KeyValueStore = Pick<Storage, "getItem" | "setItem">;

export const readReferenceMode = (store: KeyValueStore): boolean =>
  store.getItem(referenceModeStorageKey) === "true";

export const saveReferenceMode = (store: KeyValueStore, enabled: boolean): void =>
  store.setItem(referenceModeStorageKey, String(enabled));

/**
 * The lessons a learner may open, given lesson slugs in course order. Normally the first
 * lesson and every lesson whose predecessor is complete are open. With `openAll`, every
 * lesson is open.
 */
export const availableLessonSlugs = (
  orderedSlugs: readonly string[],
  completed: readonly string[],
  openAll: boolean,
): Set<string> => {
  if (openAll) return new Set(orderedSlugs);
  const done = new Set(completed);
  return new Set(
    orderedSlugs.filter((_, index) => index === 0 || done.has(orderedSlugs[index - 1])),
  );
};
