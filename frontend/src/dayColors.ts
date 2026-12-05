/**
 * One color for each workout day, so that the days are easy to tell apart.
 * The program editor and the home page use the same colors. After the last color, the list starts again.
 */
const DAY_COLORS = ['#2f6fed', '#e8590c', '#2b8a3e', '#ae3ec9', '#0c8599', '#d6336c', '#a07c00']

/** The color of the day at [index] (0 = the first day). */
export function dayColor(index: number): string {
  return DAY_COLORS[index % DAY_COLORS.length]
}
