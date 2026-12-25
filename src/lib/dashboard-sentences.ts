/** Finds a dashboard text among rows of [English, one language, another], with `{}` and `{t}` for values. */
type Row = readonly [english: string, first: string, second: string];
type Pattern = { match: RegExp; translate: boolean[]; row: Row };

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const sentencePattern = (english: string) => new RegExp(`^${english.split(/\{t?\}/).map(escape).join("(.+?)")}$`);
const fixed = (text: string) => text.replace(/\{t?\}/g, "").length;

export function translationTable(rows: readonly Row[]) {
  const exact = new Map<string, Row>();
  const patterns: Pattern[] = [];
  for (const row of rows) {
    const slots = row[0].match(/\{t?\}/g);
    if (slots) patterns.push({ row, translate: slots.map((slot) => slot === "{t}"), match: sentencePattern(row[0]) });
    else exact.set(row[0], row);
  }
  // The most specific sentence wins, so "Order {}" never swallows a longer message that starts the same way.
  patterns.sort((a, b) => fixed(b.row[0]) - fixed(a.row[0]));
  return {
    /** The words for a text that is exactly one of the rows. */
    text: (input: string, column: 1 | 2): string | undefined => exact.get(input)?.[column],
    /** The words for a sentence with values in it, or null when no row fits. */
    sentence(input: string, column: 1 | 2, translate: (text: string) => string): string | null {
      for (const pattern of patterns) {
        const match = input.match(pattern.match);
        if (!match) continue;
        let index = 0;
        return pattern.row[column].replace(/\{t?\}/g, () => {
          const value = match[index + 1] ?? "";
          return pattern.translate[index++] ? translate(value) : value;
        });
      }
      return null;
    },
  };
}

/** Tamil and Malayalam live in their own file, which only a browser that chose one of them downloads. */
let tamilMalayalam: ReturnType<typeof translationTable> | null = null;
let loading: Promise<void> | null = null;
export const tamilMalayalamReady = () => tamilMalayalam !== null;
export function loadTamilMalayalam(): Promise<void> {
  loading ??= import("@/lib/dashboard-translations-ta-ml").then(({ TAMIL_MALAYALAM }) => { tamilMalayalam = translationTable(TAMIL_MALAYALAM); })
    .catch((error: unknown) => { loading = null; throw error; });
  return loading;
}

/** The Tamil or Malayalam for a text or sentence, or null when it is not loaded or no row fits. */
export function lookUpTamilMalayalam(input: string, language: "ta" | "ml", translate: (text: string) => string): string | null {
  if (!tamilMalayalam) return null;
  const column = language === "ta" ? 1 : 2;
  const text = input.replace(/&amp;/g, "&");
  return tamilMalayalam.text(text, column) ?? tamilMalayalam.sentence(text, column, translate);
}
