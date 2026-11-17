/** A group's name on the board and in a run: A to Z for the first 26 (their keys on the board), then its number. */
export function groupName(number: number): string {
  return number >= 1 && number <= 26 ? String.fromCharCode(64 + number) : String(number);
}
