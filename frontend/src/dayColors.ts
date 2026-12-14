/**
 * One color for each workout day, so that the days are easy to tell apart.
 * The program editor and the home page use the same colors. After the last color, the list starts again.
 */
const DAY_COLORS = ['#c0fb57', '#b6a0ff', '#6cdcfa', '#ffb379', '#ff91ba', '#71e2bf', '#ffd46d']

/** The color of the day at [index] (0 = the first day). */
export function dayColor(index: number): string {
  return DAY_COLORS[index % DAY_COLORS.length]
}
