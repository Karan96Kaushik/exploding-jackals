import { DECK_RECIPE } from "./catalog.ts";
import { CARD_TYPES, type CardType } from "./types.ts";

/**
 * How many distinct drawings exist for a type. Shuffle is 2 until
 * shuffle-2.webp and shuffle-3.webp are added; then set shuffle to 4.
 * Copies past the end cycle, so four shuffles already mix the two faces.
 */
export const CARD_FACE_VARIANTS: Partial<Record<CardType, number>> = {
  attack: 4,
  nope: 5,
  skip: 4,
  shuffle: 2,
};

/** Same serial blocks createGame uses: kittens, defuses, then the rest of CARD_TYPES. */
function serialRanges(): Record<CardType, { start: number; count: number }> {
  let serial = 1;
  const ranges = {} as Record<CardType, { start: number; count: number }>;
  const order: CardType[] = [
    "exploding_kitten",
    "defuse",
    ...CARD_TYPES.filter((type) => type !== "exploding_kitten" && type !== "defuse"),
  ];
  for (const type of order) {
    const count = DECK_RECIPE[type];
    ranges[type] = { start: serial, count };
    serial += count;
  }
  return ranges;
}

const RANGES = serialRanges();

/**
 * Stable drawing index for a dealt card, or null when this type has one face
 * or the id is not from a standard deal. Null uses `/cards/full/${type}.webp`.
 */
export function artVariant(card: { id: string; type: CardType }): number | null {
  const faces = CARD_FACE_VARIANTS[card.type];
  if (!faces || faces < 2) return null;
  const match = /^card-(\d+)$/.exec(card.id);
  if (!match) return null;
  const serial = Number(match[1]);
  const range = RANGES[card.type];
  if (serial < range.start || serial >= range.start + range.count) return null;
  return (serial - range.start) % faces;
}

export function artFile(card: { id?: string; type: CardType }): string {
  if (!card.id) return `${card.type}.webp`;
  const variant = artVariant({ id: card.id, type: card.type });
  if (variant === null) return `${card.type}.webp`;
  return `${card.type}-${variant}.webp`;
}
