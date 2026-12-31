/**
 * Starting prices, in whole rupees. The browser never supplies an amount: it
 * sends product ids and quantities, and the price comes from here plus whatever
 * the admin has changed. Keep in step with src/data/catalog.ts; `npm test`
 * checks that both agree.
 */
export interface Item {
  name: string;
  category: string;
  priceInr: number;
  availability?: string;
  permanentInr?: number | null;
  permanentAvailability?: string;
}

export const CATALOG: Record<string, Item> = {
  "dragon-west": { name: "Dragon West", category: "fruit", priceInr: 2100, permanentInr: 3521, permanentAvailability: "in_stock" },
  "dragon-east": { name: "Dragon East", category: "fruit", priceInr: 1800, permanentInr: 3521, permanentAvailability: "in_stock" },
  "kitsune": { name: "Kitsune", category: "fruit", priceInr: 450, permanentInr: 3019, permanentAvailability: "in_stock" },
  "magnet": { name: "Magnet", category: "fruit", priceInr: 350, permanentInr: 1949, permanentAvailability: "in_stock" },
  "control": { name: "Control", category: "fruit", priceInr: 160, permanentInr: null, permanentAvailability: "out_of_stock" },
  "yeti": { name: "Yeti", category: "fruit", priceInr: 160, permanentInr: 1821, permanentAvailability: "in_stock" },
  "tiger": { name: "Tiger", category: "fruit", priceInr: 160, permanentInr: 1824, permanentAvailability: "in_stock" },
  "gas": { name: "Gas", category: "fruit", priceInr: 90, permanentInr: 1579, permanentAvailability: "in_stock" },
  "venom": { name: "Venom", category: "fruit", priceInr: 180, permanentInr: 2200, permanentAvailability: "in_stock" },
  "dough": { name: "Dough", category: "fruit", priceInr: 45, permanentInr: 1629, permanentAvailability: "in_stock" },
  "lightning": { name: "Lightning", category: "fruit", priceInr: 35, permanentInr: 1449, permanentAvailability: "in_stock" },
  "trex": { name: "T-Rex", category: "fruit", priceInr: 35, permanentInr: 1279, permanentAvailability: "in_stock" },
  "buddha": { name: "Buddha", category: "fruit", priceInr: 20, permanentInr: 1065, permanentAvailability: "in_stock" },
  "portal": { name: "Portal", category: "fruit", priceInr: 20, permanentInr: 1339, permanentAvailability: "in_stock" },
  "mammoth": { name: "Mammoth", category: "fruit", priceInr: 20, permanentInr: 1274, permanentAvailability: "in_stock" },
  "spirit": { name: "Spirit", category: "fruit", priceInr: 20, permanentInr: 1599, permanentAvailability: "in_stock" },
  "gravity": { name: "Gravity", category: "fruit", priceInr: 20, permanentInr: 1412, permanentAvailability: "in_stock" },
  "pain": { name: "Pain", category: "fruit", priceInr: 20, permanentInr: 1394, permanentAvailability: "in_stock" },
  "dogblade": { name: "Dogblade", category: "special", priceInr: 1300 },
  "fiend-yeti": { name: "Fiend Yeti", category: "special", priceInr: 900 },
  "galaxy-kit": { name: "Galaxy Kit", category: "special", priceInr: 6000 },
  "embered-drag": { name: "Embered Drag", category: "special", priceInr: 5000 },
  "crimson-kit": { name: "Crimson Kit", category: "special", priceInr: 5000 },
  "arcsteel": { name: "Arcsteel", category: "special", priceInr: 2500 },
  "ruinic": { name: "Ruinic", category: "special", priceInr: 1800 },
  "starlight": { name: "Starlight", category: "special", priceInr: 250 },
  "divine-portal": { name: "Divine Portal", category: "special", priceInr: 1700 },
  "werewolf": { name: "Werewolf", category: "special", priceInr: 800 },
  "gp-2x-money": { name: "2x Money", category: "gamepass", priceInr: 350 },
  "gp-2x-mastery": { name: "2x Mastery", category: "gamepass", priceInr: 350 },
  "gp-storage": { name: "+1 Storage", category: "gamepass", priceInr: 360 },
  "gp-dark-blade": { name: "Dark Blade", category: "gamepass", priceInr: 930 },
  "box-1": { name: "Chromatic Box 1x Spin", category: "box", priceInr: 210 },
  "box-3": { name: "Chromatic Box 3x Spin", category: "box", priceInr: 450 },
  "box-10": { name: "Chromatic Box 10x Spin", category: "box", priceInr: 1250 },
  "box-50": { name: "Chromatic Box 50x Spin", category: "box", priceInr: 5640 },
};

export const MAX_QTY_PER_LINE = 20;
