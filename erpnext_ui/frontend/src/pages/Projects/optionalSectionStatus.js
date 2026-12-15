export function optionalSectionStatus(added, t) {
  return { text: t(added ? "bomReview.added" : "bomReview.checkIfNeeded"), className: added ? "text-success" : "text-warning" };
}
