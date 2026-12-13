// The types of the layouts a ChestUI takes, and of the keys and names in them.

/** 1-6 rows of 9 characters; each character is a key, `" "` an empty slot and `"_"` an empty input slot. */
export type ChestUIRows = readonly string[];

/** One layout, or named layouts that `ChestUI.layout` switches between. */
export type ChestUILayouts =
  ChestUIRows | { readonly [name: string]: ChestUIRows };

type CharsOf<S extends string> = string extends S
  ? string
  : S extends `${infer Head}${infer Rest}`
    ? (Head extends " " ? never : Head) | CharsOf<Rest>
    : never;
type RowsOf<L> = L extends ChestUIRows ? L : L[keyof L];

/** The keys the layouts use. */
export type ChestUIKey<L extends ChestUILayouts> = CharsOf<
  RowsOf<L>[number] & string
>;

/** The names of the layouts; none when there is only one. */
export type ChestUILayoutName<L extends ChestUILayouts> = L extends ChestUIRows
  ? never
  : keyof L & string;

export function isSingleLayout(
  layouts: ChestUILayouts,
): layouts is ChestUIRows {
  return Array.isArray(layouts);
}

export function everyLayout(layouts: ChestUILayouts): ChestUIRows[] {
  return isSingleLayout(layouts) ? [layouts] : Object.values(layouts);
}
