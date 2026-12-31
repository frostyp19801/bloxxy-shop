/**
 * Authoritative server-side price list, in whole rupees.
 *
 * The browser NEVER supplies an amount. It sends product ids + quantities and
 * this table decides what is charged. Keep it in sync with src/data/catalog.ts;
 * `node server/selftest.js` asserts the two agree.
 */
export const CATALOG = {
  "dragon-west": { name: "Dragon West", priceInr: 2100, category: "fruit" },
  "dragon-east": { name: "Dragon East", priceInr: 1800, category: "fruit" },
  kitsune: { name: "Kitsune", priceInr: 450, category: "fruit" },
  magnet: { name: "Magnet", priceInr: 350, category: "fruit" },
  control: { name: "Control", priceInr: 160, category: "fruit" },
  yeti: { name: "Yeti", priceInr: 160, category: "fruit" },
  tiger: { name: "Tiger", priceInr: 160, category: "fruit" },
  gas: { name: "Gas", priceInr: 90, category: "fruit" },
  venom: { name: "Venom", priceInr: 180, category: "fruit" },
  dough: { name: "Dough", priceInr: 45, category: "fruit" },
  lightning: { name: "Lightning", priceInr: 35, category: "fruit" },
  trex: { name: "T-Rex", priceInr: 35, category: "fruit" },
  buddha: { name: "Buddha", priceInr: 20, category: "fruit" },
  portal: { name: "Portal", priceInr: 20, category: "fruit" },
  mammoth: { name: "Mammoth", priceInr: 20, category: "fruit" },
  spirit: { name: "Spirit", priceInr: 20, category: "fruit" },
  gravity: { name: "Gravity", priceInr: 20, category: "fruit" },
  pain: { name: "Pain", priceInr: 20, category: "fruit" },
  dogblade: { name: "Dogblade", priceInr: 1300, category: "special" },
  "fiend-yeti": { name: "Fiend Yeti", priceInr: 900, category: "special" },
  "galaxy-kit": { name: "Galaxy Kit", priceInr: 6000, category: "special" },
  "embered-drag": { name: "Embered Drag", priceInr: 5000, category: "special" },
  "crimson-kit": { name: "Crimson Kit", priceInr: 5000, category: "special" },
  arcsteel: { name: "Arcsteel", priceInr: 2500, category: "special" },
  ruinic: { name: "Ruinic", priceInr: 1800, category: "special" },
  starlight: { name: "Starlight", priceInr: 250, category: "special" },
  "divine-portal": { name: "Divine Portal", priceInr: 1700, category: "special" },
  werewolf: { name: "Werewolf", priceInr: 800, category: "special" },
};

export const MAX_QTY_PER_LINE = 20;
