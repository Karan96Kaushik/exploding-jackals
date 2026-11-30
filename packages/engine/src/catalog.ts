import { CAT_TYPES, CARD_TYPES, type CardType, type CatType } from "./types.ts";

export interface CardInfo {
  type: CardType;
  name: string;
  /** Short original reminder of what the card does. Not flavor text from the printed cards. */
  hint: string;
  color: string;
  ink: string;
}

export const CARD_INFO: Record<CardType, CardInfo> = {
  exploding_kitten: {
    type: "exploding_kitten",
    name: "Exploding Kitten",
    hint: "Draw this without a Defuse and you are out.",
    color: "#ff5a36",
    ink: "#1a1224",
  },
  defuse: {
    type: "defuse",
    name: "Defuse",
    hint: "Secretly put an Exploding Kitten back anywhere in the deck.",
    color: "#8fd46a",
    ink: "#14301a",
  },
  nope: {
    type: "nope",
    name: "Nope",
    hint: "Cancel a card or a combo. Another Nope cancels the Nope.",
    color: "#ff4d8d",
    ink: "#1a1224",
  },
  attack: {
    type: "attack",
    name: "Attack",
    hint: "End your turn without drawing. The next player takes 2 turns.",
    color: "#ff8a3d",
    ink: "#1a1224",
  },
  skip: {
    type: "skip",
    name: "Skip",
    hint: "End your current turn without drawing.",
    color: "#4cc3ff",
    ink: "#08202c",
  },
  favor: {
    type: "favor",
    name: "Favor",
    hint: "Another player gives you a card of their choice.",
    color: "#ffd166",
    ink: "#1a1224",
  },
  shuffle: {
    type: "shuffle",
    name: "Shuffle",
    hint: "Shuffle the draw pile.",
    color: "#b388ff",
    ink: "#1a1224",
  },
  see_the_future: {
    type: "see_the_future",
    name: "See the Future",
    hint: "Privately look at the top 3 cards of the deck.",
    color: "#7aa2ff",
    ink: "#0d1840",
  },
  tacocat: {
    type: "tacocat",
    name: "Tacocat",
    hint: "Useless alone. Pair or triple it, or include it in five different cards.",
    color: "#ffb703",
    ink: "#1a1224",
  },
  cattermelon: {
    type: "cattermelon",
    name: "Cattermelon",
    hint: "Useless alone. Pair or triple it, or include it in five different cards.",
    color: "#ff6b6b",
    ink: "#1a1224",
  },
  hairy_potato_cat: {
    type: "hairy_potato_cat",
    name: "Hairy Potato Cat",
    hint: "Useless alone. Pair or triple it, or include it in five different cards.",
    color: "#c9894b",
    ink: "#1a1224",
  },
  beard_cat: {
    type: "beard_cat",
    name: "Beard Cat",
    hint: "Useless alone. Pair or triple it, or include it in five different cards.",
    color: "#8d6e63",
    ink: "#fff8ee",
  },
  rainbow_ralphing_cat: {
    type: "rainbow_ralphing_cat",
    name: "Rainbow-Ralphing Cat",
    hint: "Useless alone. Pair or triple it, or include it in five different cards.",
    color: "#5ad6c4",
    ink: "#08221e",
  },
};

/** Copies in a fresh base-game deck, before setup removes extras. */
export const DECK_RECIPE: Record<CardType, number> = {
  exploding_kitten: 4,
  defuse: 6,
  nope: 5,
  attack: 4,
  skip: 4,
  favor: 4,
  shuffle: 4,
  see_the_future: 5,
  tacocat: 4,
  cattermelon: 4,
  hairy_potato_cat: 4,
  beard_cat: 4,
  rainbow_ralphing_cat: 4,
};

export const FULL_DECK_SIZE = CARD_TYPES.reduce((sum, type) => sum + DECK_RECIPE[type], 0);

export const PLAYER_MIN = 2;
export const PLAYER_MAX = 5;

const CAT_SET = new Set<string>(CAT_TYPES);

export function isCat(type: CardType): type is CatType {
  return CAT_SET.has(type);
}

export function cardName(type: CardType): string {
  return CARD_INFO[type].name;
}

export interface SelectionRead {
  valid: boolean;
  label: string;
  needsTarget: boolean;
  needsNamedCard: boolean;
}

/** What a set of selected card types would do, before the server confirms it. */
export function describeSelection(types: CardType[]): SelectionRead {
  if (types.length === 0) {
    return {
      valid: false,
      label: "Play cards, or draw.",
      needsTarget: false,
      needsNamedCard: false,
    };
  }
  if (types.length === 1) {
    const type = types[0]!;
    if (type === "favor") {
      return { valid: true, label: "Favor — they choose a card to give you.", needsTarget: true, needsNamedCard: false };
    }
    if (type === "attack" || type === "skip" || type === "shuffle" || type === "see_the_future") {
      return { valid: true, label: CARD_INFO[type].hint, needsTarget: false, needsNamedCard: false };
    }
    if (type === "nope") {
      return { valid: false, label: "Nope waits until someone plays a card.", needsTarget: false, needsNamedCard: false };
    }
    if (type === "defuse") {
      return { valid: false, label: "Defuse is only played on an Exploding Kitten.", needsTarget: false, needsNamedCard: false };
    }
    if (isCat(type)) {
      return { valid: false, label: "Cat cards do nothing alone. Play a pair, three, or five different cards.", needsTarget: false, needsNamedCard: false };
    }
    return { valid: false, label: "You can't play that.", needsTarget: false, needsNamedCard: false };
  }
  if (types.length === 2 || types.length === 3) {
    const allCats = types.every(isCat);
    const same = types.every((type) => type === types[0]);
    if (!allCats || !same) {
      return {
        valid: false,
        label: "Pairs and three-of-a-kind have to be matching cat cards.",
        needsTarget: false,
        needsNamedCard: false,
      };
    }
    if (types.length === 2) {
      return {
        valid: true,
        label: `Pair of ${cardName(types[0]!)} — steal a random card.`,
        needsTarget: true,
        needsNamedCard: false,
      };
    }
    return {
      valid: true,
      label: `Three ${cardName(types[0]!)} — name the card you want.`,
      needsTarget: true,
      needsNamedCard: true,
    };
  }
  if (types.length === 5) {
    const unique = new Set(types);
    if (unique.size !== 5) {
      return {
        valid: false,
        label: "Five-card combo needs five cards with different names.",
        needsTarget: false,
        needsNamedCard: false,
      };
    }
    return {
      valid: true,
      label: "Five different cards — take one from the discard pile.",
      needsTarget: false,
      needsNamedCard: false,
    };
  }
  return {
    valid: false,
    label: "Play 1 action, a cat pair, three matching cats, or five different cards.",
    needsTarget: false,
    needsNamedCard: false,
  };
}
