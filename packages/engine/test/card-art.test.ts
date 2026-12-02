import { describe, expect, it } from "vitest";
import { artFile, artVariant } from "../src/card-art.ts";
import { mulberry32 } from "../src/rng.ts";
import { createGame } from "../src/setup.ts";
import type { Card, CardType, GameState } from "../src/types.ts";

function everyCard(state: GameState): Card[] {
  return [
    ...state.deck,
    ...state.discard,
    ...state.removed,
    ...state.players.flatMap((player) => player.hand),
  ];
}

function variants(cards: Card[]): number[] {
  return cards.map((card) => artVariant(card)).sort((a, b) => (a ?? -1) - (b ?? -1)) as number[];
}

describe("card face variants", () => {
  const state = createGame(
    [
      { id: "ada", name: "Ada" },
      { id: "computer", name: "Computer" },
    ],
    mulberry32(4),
  );
  const cards = everyCard(state);

  it("gives every Attack, Nope, and Skip its own face", () => {
    expect(variants(cards.filter((card) => card.type === "attack"))).toEqual([0, 1, 2, 3]);
    expect(variants(cards.filter((card) => card.type === "nope"))).toEqual([0, 1, 2, 3, 4]);
    expect(variants(cards.filter((card) => card.type === "skip"))).toEqual([0, 1, 2, 3]);
  });

  it("gives Shuffle, See the Future, and Favor their own faces", () => {
    expect(variants(cards.filter((card) => card.type === "shuffle"))).toEqual([0, 1, 2, 3]);
    expect(variants(cards.filter((card) => card.type === "see_the_future"))).toEqual([0, 1, 2, 3, 4]);
    expect(variants(cards.filter((card) => card.type === "favor"))).toEqual([0, 1, 2, 3]);
    expect(artFile(cards.find((card) => card.id === "card-27")!)).toBe("favor-3.webp");
  });

  it("varies Defuse faces for the opening hands and the copies put back in the deck", () => {
    const byId = Object.fromEntries(cards.map((card) => [card.id, card]));
    const opening = [byId["card-10"], byId["card-9"]];
    const returned = [byId["card-5"], byId["card-6"]];
    expect(opening.every((card) => card?.type === "defuse")).toBe(true);
    expect(returned.every((card) => card?.type === "defuse")).toBe(true);
    expect(opening.map((card) => artVariant(card!))).toEqual([5, 4]);
    expect(returned.map((card) => artVariant(card!))).toEqual([0, 1]);
    const dealtIds = state.players.flatMap((player) => player.hand.map((card) => card.id));
    expect(dealtIds).toEqual(expect.arrayContaining(["card-10", "card-9"]));
    expect(artFile(byId["card-10"]!)).toBe("defuse-5.webp");
    expect(artFile(byId["card-5"]!)).toBe("defuse-0.webp");
  });

  it("gives every Exploding Kitten its own face, in the deck and held out", () => {
    const kittens = cards
      .filter((card) => card.type === "exploding_kitten")
      .sort((a, b) => Number(a.id.slice(5)) - Number(b.id.slice(5)));
    expect(kittens.map((card) => artFile(card))).toEqual([
      "exploding_kitten-0.webp",
      "exploding_kitten-1.webp",
      "exploding_kitten-2.webp",
      "exploding_kitten-3.webp",
    ]);
    const inDeck = state.deck.filter((card) => card.type === "exploding_kitten").map((card) => artFile(card));
    const heldOut = state.removed.filter((card) => card.type === "exploding_kitten").map((card) => artVariant(card));
    expect(inDeck).toEqual(["exploding_kitten-0.webp"]);
    expect(heldOut.sort()).toEqual([1, 2, 3]);
    const full = createGame(
      ["Ada", "Bea", "Cy", "Dee", "Eve"].map((name) => ({ id: name, name })),
      mulberry32(4),
    );
    const dealt = full.deck.filter((card) => card.type === "exploding_kitten").map((card) => artVariant(card));
    expect(dealt.sort()).toEqual([0, 1, 2, 3]);
  });

  it("keeps cats on the single type file and ignores unknown ids", () => {
    for (const type of ["tacocat", "cattermelon", "hairy_potato_cat", "beard_cat", "rainbow_ralphing_cat"] as const) {
      const cat = cards.find((card) => card.type === type);
      expect(artVariant(cat!)).toBeNull();
      expect(artFile(cat!)).toBe(`${type}.webp`);
    }
    expect(artVariant({ id: "legacy", type: "attack" })).toBeNull();
    expect(artFile({ id: "legacy", type: "attack" })).toBe("attack.webp");
    expect(artFile({ type: "skip" as CardType })).toBe("skip.webp");
  });
});
