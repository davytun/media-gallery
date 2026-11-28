export type EventThemeVariables = Partial<Record<`--${string}`, string>>;

export type EventTheme = Readonly<{
  id: string;
  variables?: EventThemeVariables;
}>;

export const defaultEventTheme: EventTheme = Object.freeze({ id: "default" });

const harvest2026Theme: EventTheme = Object.freeze({ id: "harvest-2026" });

// Register approved event art direction here without changing event data.
const eventThemes: ReadonlyMap<string, EventTheme> = new Map<string, EventTheme>([
  ["harvest-2026", harvest2026Theme],
]);

export function getEventTheme(slug: string): EventTheme {
  return eventThemes.get(slug) ?? defaultEventTheme;
}
