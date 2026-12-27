import React from 'react';
import { isoDateTimeAttr } from '@/lib/date-time-attr';

/**
 * Renders a displayed date/datetime string unchanged, wrapped in
 * <time dateTime={iso}> when a machine-readable value can be derived
 * (see lib/date-time-attr). Non-date labels render as plain text (or
 * a styled span when className is given) with no fabricated dateTime.
 * Display copy is never altered.
 */
export function DateTimeValue({
  value,
  className,
}: {
  value: string;
  className?: string;
}) {
  const dateTime = isoDateTimeAttr(value);
  if (!dateTime) {
    return className ? <span className={className}>{value}</span> : <>{value}</>;
  }
  return (
    <time dateTime={dateTime} className={className}>
      {value}
    </time>
  );
}

/**
 * Sentence-template variant for localised strings such as
 * "Decided {date}" / "ਫ਼ੈਸਲਾ {date} ਨੂੰ": the template text renders
 * exactly as before, with only the substituted date wrapped in
 * <time dateTime>. If the template has no {date} placeholder (some
 * locales omit it), the template renders alone, as the previous
 * String.replace behaviour did.
 */
export function TemplatedDateTime({
  template,
  value,
}: {
  template: string;
  value: string;
}) {
  const parts = template.split('{date}');
  if (parts.length === 1) return <>{template}</>;
  return (
    <>
      {parts.map((part, index) => (
        <React.Fragment key={index}>
          {index > 0 && <DateTimeValue value={value} />}
          {part}
        </React.Fragment>
      ))}
    </>
  );
}
