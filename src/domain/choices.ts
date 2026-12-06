import { parseDollarsToCents } from "./money";

/**
 * One line of the menu editor's "choices" box, parsed.
 *
 * A choice may carry a price difference from the Package's own price, written
 * as a signed amount at the end of the line:
 *
 *   Sourdough              -> no difference
 *   Gluten free +2.50      -> costs $2.50 more
 *   No cheese -1.00        -> costs $1.00 less
 *
 * The sign is required. Without it, "Lasagna 2.50" would silently become a
 * $2.50 surcharge on a choice the cafe meant to name that way.
 */
export type ParsedChoice = {
  name: string;
  priceDeltaCents: number;
};

const SIGNED_AMOUNT_AT_END = /^(.*?)\s*([+-])\s*\$?\s*(\d+(?:\.\d{1,2})?)$/;

export function parseChoiceLine(line: string): ParsedChoice | null {
  const trimmed = line.trim();
  if (!trimmed) return null;

  const match = SIGNED_AMOUNT_AT_END.exec(trimmed);
  if (!match) return { name: trimmed, priceDeltaCents: 0 };

  const [, rawName, sign, amount] = match;
  const name = rawName.trim();

  // "+2.50" with nothing before it is a price, not a choice.
  if (!name) return null;

  const cents = parseDollarsToCents(amount);
  if (cents === null) return { name: trimmed, priceDeltaCents: 0 };

  return { name, priceDeltaCents: sign === "-" ? -cents : cents };
}

export function parseChoiceLines(text: string): ParsedChoice[] {
  return text
    .split("\n")
    .map(parseChoiceLine)
    .filter((o): o is ParsedChoice => o !== null);
}

/**
 * The inverse of {@link parseChoiceLine}, so the menu editor can show a saved
 * choice back to the cafe in the same form they typed it.
 */
export function formatChoiceLine(choice: ParsedChoice): string {
  if (choice.priceDeltaCents === 0) return choice.name;

  const sign = choice.priceDeltaCents < 0 ? "-" : "+";
  const abs = Math.abs(choice.priceDeltaCents);
  const dollars = Math.floor(abs / 100);
  const cents = abs % 100;

  return `${choice.name} ${sign}${dollars}.${String(cents).padStart(2, "0")}`;
}

export function formatChoiceLines(choices: ParsedChoice[]): string {
  return choices.map(formatChoiceLine).join("\n");
}
