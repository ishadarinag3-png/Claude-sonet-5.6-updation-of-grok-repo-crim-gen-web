// Draft-status labels for Advanced Practice lesson bodies, kept in a slim
// module so client components (ChapterReader) do not statically import
// lib/advanced-practice/lesson-bodies and its whole lesson corpus into
// First Load JS (perf6). Values are verbatim; lesson-bodies re-exports
// them for existing importers.

export const ADVANCED_LESSON_STATUS = 'Draft — Legal Verification Pending';
export const ADVANCED_LESSON_STATUS_PA = 'ਖਰੜਾ — ਕਾਨੂੰਨੀ ਤਸਦੀਕ ਬਾਕੀ';
