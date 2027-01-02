type Positioned = { id: string; category: string | null };

export type Direction = "up" | "down";

/**
 * The menu as it reads on the page: each category where its first Package
 * falls, with all of that category's Packages together beneath it.
 */
export function groupByCategory<T extends Positioned>(rows: T[]): { category: string | null; items: T[] }[] {
  const groups = new Map<string | null, T[]>();
  for (const row of rows) {
    const key = row.category || null;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return [...groups.entries()].map(([category, items]) => ({ category, items }));
}

function swapped<T>(list: T[], index: number, direction: Direction): T[] {
  const other = direction === "up" ? index - 1 : index + 1;
  if (index < 0 || other < 0 || other >= list.length) return list;
  const next = [...list];
  [next[index], next[other]] = [next[other], next[index]];
  return next;
}

/** The menu's Package ids in order, after moving one Package within its category. */
export function movePackageWithin(rows: Positioned[], id: string, direction: Direction): string[] {
  return groupByCategory(rows).flatMap(({ items }) =>
    swapped(items, items.findIndex((i) => i.id === id), direction).map((i) => i.id),
  );
}

/** The menu's Package ids in order, after moving a whole category past its neighbour. */
export function moveCategoryPast(
  rows: Positioned[],
  category: string | null,
  direction: Direction,
): string[] {
  const groups = groupByCategory(rows);
  return swapped(groups, groups.findIndex((g) => g.category === category), direction).flatMap((g) =>
    g.items.map((i) => i.id),
  );
}
