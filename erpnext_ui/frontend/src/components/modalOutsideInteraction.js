export function shouldPreventModalOutsideClose(event, preventOutsideClose) {
  return Boolean(preventOutsideClose || event.target?.closest?.("[data-linkfield-popup]"));
}
