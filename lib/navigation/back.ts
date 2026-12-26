/** Use only browser-confirmed same-origin history; never guess from history.length. */

const MAX_PARENT_HREF_LENGTH = 2048;

/**
 * Only internal absolute paths may be pushed: a single leading slash, no
 * scheme/authority, backslash, whitespace/control characters, or dot-segment
 * traversal (raw or percent-encoded). Anything else falls back to '/'.
 */
function safeParentHref(parentHref: string): string {
  if (
    typeof parentHref !== 'string' ||
    parentHref.length === 0 ||
    parentHref.length > MAX_PARENT_HREF_LENGTH ||
    !parentHref.startsWith('/') ||
    parentHref.startsWith('//') ||
    /[\s\\\u0000-\u001f\u007f]/.test(parentHref)
  ) {
    return '/';
  }
  const path = parentHref.split(/[?#]/, 1)[0];
  for (const segment of path.split('/')) {
    let decoded = segment;
    try {
      decoded = decodeURIComponent(segment);
    } catch {
      return '/';
    }
    const bare = decoded.replace(/;.*$/, '');
    if (bare === '.' || bare === '..' || decoded.includes('/') || decoded.includes('\\')) {
      return '/';
    }
  }
  return parentHref;
}

export function navigateAcademyBack(
  router: { back(): void; push(href: string): void },
  parentHref: string,
  browser: { history: { length: number }; navigation?: { canGoBack: boolean } },
): void {
  // Snapshot each collaborator exactly once: flipping/throwing getters must
  // not change the decision mid-flight or break navigation.
  let back: unknown;
  let push: unknown;
  try {
    back = router?.back;
    push = router?.push;
  } catch {
    return;
  }
  let canGoBack = false;
  try {
    canGoBack = browser?.navigation?.canGoBack === true;
  } catch {
    canGoBack = false;
  }
  if (canGoBack && typeof back === 'function') {
    (back as () => void).call(router);
  } else if (typeof push === 'function') {
    (push as (href: string) => void).call(router, safeParentHref(parentHref));
  }
}
