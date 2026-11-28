export type EventThemeVariables = Partial<Record<`--${string}`, string>>;

export type EventTheme = Readonly<{
  id: string;
  variables?: EventThemeVariables;
}>;

export const defaultEventTheme: EventTheme = Object.freeze({ id: "default" });

// Register approved event art direction here without changing event data.
const eventThemes: ReadonlyMap<string, EventTheme> = new Map<string, EventTheme>();

export function getEventTheme(slug: string): EventTheme {
  return eventThemes.get(slug) ?? defaultEventTheme;
}
