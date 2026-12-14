export function optionalSectionStatus(added, t) {
  return { text: t(added ? "bomReview.added" : "bomReview.checkIfNeeded"), className: added ? "text-green-700 dark:text-green-400" : "text-amber-700 dark:text-amber-400" };
}
