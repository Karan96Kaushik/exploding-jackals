import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../public/cards/placeholder");

function svg(body) {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 150">${body}</svg>\n`;
}

function cat(fill, extra = "") {
  return `
    <ellipse cx="100" cy="92" rx="48" ry="38" fill="${fill}" stroke="#24180f" stroke-width="6"/>
    <path d="M62 78 L48 34 L90 62 Z" fill="${fill}" stroke="#24180f" stroke-width="6" stroke-linejoin="round"/>
    <path d="M138 78 L152 34 L110 62 Z" fill="${fill}" stroke="#24180f" stroke-width="6" stroke-linejoin="round"/>
    <circle cx="84" cy="90" r="6" fill="#24180f"/>
    <circle cx="116" cy="90" r="6" fill="#24180f"/>
    <path d="M92 106 Q100 114 108 106" fill="none" stroke="#24180f" stroke-width="4" stroke-linecap="round"/>
    ${extra}`;
}

function jackalEars() {
  return `
    <path d="M58 70 L46 18 L86 52 Z" fill="#f0c27a" stroke="#24180f" stroke-width="6" stroke-linejoin="round"/>
    <path d="M142 70 L154 18 L114 52 Z" fill="#e39b3a" stroke="#24180f" stroke-width="6" stroke-linejoin="round"/>
    <path d="M58 48 L66 28 L72 50 Z" fill="#24180f"/>
    <path d="M142 48 L134 28 L128 50 Z" fill="#24180f"/>`;
}

const cards = {
  exploding_kitten: svg(`
    <circle cx="100" cy="78" r="46" fill="#ffd1a8" stroke="#24180f" stroke-width="6"/>
    ${cat("#ffb085", `<path d="M40 40 L70 20 L60 55 Z" fill="#d4532b"/><path d="M160 36 L130 18 L140 58 Z" fill="#e39b3a"/>`)}
  `),
  defuse: svg(`
    <rect x="36" y="48" width="128" height="18" rx="8" fill="#7dce5a" stroke="#24180f" stroke-width="6"/>
    <circle cx="70" cy="57" r="16" fill="#f8ecd4" stroke="#24180f" stroke-width="6"/>
    <circle cx="130" cy="57" r="16" fill="#f8ecd4" stroke="#24180f" stroke-width="6"/>
    <path d="M78 40 L122 74" stroke="#24180f" stroke-width="6" stroke-linecap="round"/>
    ${jackalEars()}
  `),
  nope: svg(`
    <rect x="28" y="36" width="144" height="78" rx="16" fill="#ff8f7a" stroke="#24180f" stroke-width="6" transform="rotate(-8 100 75)"/>
    <text x="100" y="86" text-anchor="middle" font-family="Nunito, sans-serif" font-size="36" font-weight="800" fill="#24180f" transform="rotate(-8 100 75)">NOPE</text>
  `),
  attack: svg(`
    <path d="M48 110 L78 28 L92 70 L128 24 L112 112 Z" fill="#d4532b" stroke="#24180f" stroke-width="6" stroke-linejoin="round"/>
    <path d="M108 110 L138 40 L150 78 L176 36 L160 112 Z" fill="#e39b3a" stroke="#24180f" stroke-width="6" stroke-linejoin="round"/>
  `),
  skip: svg(`
    <path d="M46 96 C46 40 150 40 150 78 C150 112 70 100 78 70" fill="none" stroke="#1f8f8a" stroke-width="12" stroke-linecap="round"/>
    <path d="M64 78 L86 58 L82 90 Z" fill="#24180f"/>
  `),
  favor: svg(`
    <path d="M100 118 L48 72 C28 52 48 28 70 40 C82 28 118 28 130 40 C152 28 172 52 152 72 Z" fill="#ff8f7a" stroke="#24180f" stroke-width="6" stroke-linejoin="round"/>
  `),
  shuffle: svg(`
    <path d="M48 48 H130 L112 32 M130 48 L112 64" fill="none" stroke="#6c4ce2" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M152 102 H70 L88 86 M70 102 L88 118" fill="none" stroke="#e39b3a" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/>
  `),
  see_the_future: svg(`
    <ellipse cx="100" cy="78" rx="46" ry="32" fill="#d7ecff" stroke="#24180f" stroke-width="6"/>
    <circle cx="100" cy="78" r="14" fill="#24180f"/>
    <circle cx="106" cy="72" r="4" fill="#fffaf1"/>
  `),
  tacocat: svg(cat("#f0c27a", `
    <path d="M58 48 Q100 8 142 48 Q100 28 58 48 Z" fill="#e39b3a" stroke="#24180f" stroke-width="5"/>
    <path d="M78 44 Q100 28 122 44" fill="#7dce5a"/>
  `)),
  cattermelon: svg(cat("#ff8f7a", `
    <path d="M70 36 Q100 8 130 36 Q100 20 70 36 Z" fill="#7dce5a" stroke="#24180f" stroke-width="5"/>
    <path d="M86 40 Q100 28 114 40" fill="#24180f"/>
  `)),
  hairy_potato_cat: svg(`
    <ellipse cx="100" cy="90" rx="52" ry="36" fill="#c9842a" stroke="#24180f" stroke-width="6"/>
    <path d="M70 62 L62 28 L92 58 Z" fill="#c9842a" stroke="#24180f" stroke-width="6" stroke-linejoin="round"/>
    <path d="M130 62 L138 28 L108 58 Z" fill="#c9842a" stroke="#24180f" stroke-width="6" stroke-linejoin="round"/>
    <path d="M40 80 q10 -16 8 4 M54 70 q8 -18 4 8 M150 78 q-8 -16 -6 6 M164 92 q-10 -14 -4 8" fill="none" stroke="#24180f" stroke-width="3" stroke-linecap="round"/>
    <circle cx="84" cy="90" r="5" fill="#24180f"/>
    <circle cx="116" cy="90" r="5" fill="#24180f"/>
  `),
  beard_cat: svg(cat("#d7b899", `
    <path d="M78 108 Q100 138 122 108 Q100 122 78 108 Z" fill="#6b5344" stroke="#24180f" stroke-width="4"/>
  `)),
  rainbow_ralphing_cat: svg(cat("#fffaf1", `
    <path d="M48 70 Q100 20 152 70" fill="none" stroke="#d4532b" stroke-width="5"/>
    <path d="M56 78 Q100 32 144 78" fill="none" stroke="#e39b3a" stroke-width="5"/>
    <path d="M64 86 Q100 44 136 86" fill="none" stroke="#1f8f8a" stroke-width="5"/>
  `)),
  back: svg(`
    <rect width="200" height="150" fill="#c9842a"/>
    ${jackalEars()}
    <ellipse cx="100" cy="96" rx="36" ry="28" fill="#f6d7a4" stroke="#24180f" stroke-width="6"/>
    <circle cx="88" cy="96" r="4" fill="#24180f"/>
    <circle cx="112" cy="96" r="4" fill="#24180f"/>
    <circle cx="74" cy="104" r="4" fill="#ff8f7a"/>
    <circle cx="126" cy="104" r="4" fill="#ff8f7a"/>
  `),
};

await mkdir(dir, { recursive: true });
await mkdir(path.resolve(dir, "../full"), { recursive: true });
for (const [name, contents] of Object.entries(cards)) {
  await writeFile(path.join(dir, `${name}.svg`), contents);
}
console.log(`wrote ${Object.keys(cards).length} cards`);
