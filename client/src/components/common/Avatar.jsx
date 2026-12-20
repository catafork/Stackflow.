/**
 * Reusable accessible user/contact avatar using Medi Reminder's existing `.avatar` design classes.
 */
export function Avatar({ name = 'U', src = '', size = 'md' }) {
  const initials = String(name || 'U')
    .trim()
    .split(/\s+/)
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const sizeClass =
    size === 'xs'
      ? 'avatar-xs'
      : size === 'sm'
        ? 'avatar-sm'
        : size === 'lg'
          ? 'avatar-lg'
          : '';

  if (src) {
    return (
      <img
        src={src}
        loading="lazy"
        decoding="async"
        alt={name}
        className={`avatar ${sizeClass}`.trim()}
      />
    );
  }

  return (
    <span className={`avatar avatar-teal ${sizeClass}`.trim()} aria-hidden="true">
      {initials || 'U'}
    </span>
  );
}
