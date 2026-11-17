/**
 * Which tab a key moves to, following the WAI-ARIA tabs pattern: the arrows step and wrap around, Home and End jump
 * to the ends. `null` means the key is not ours and the browser should handle it.
 */
export function tabAfterKey(values: readonly string[], current: string, key: string): string | null {
  if (values.length === 0) return null;
  const index = values.indexOf(current);
  switch (key) {
    case 'ArrowRight':
      return values[(index + 1) % values.length] ?? null;
    case 'ArrowLeft':
      return values[(index <= 0 ? values.length : index) - 1] ?? null;
    case 'Home':
      return values[0] ?? null;
    case 'End':
      return values[values.length - 1] ?? null;
    default:
      return null;
  }
}
