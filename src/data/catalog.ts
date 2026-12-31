import dragonWest from "../assets/products/dragon-west.webp";
import dragonEast from "../assets/products/dragon-east.webp";
import kitsune from "../assets/products/kitsune.webp";
import magnet from "../assets/products/magnet.webp";
import control from "../assets/products/control.webp";
import yeti from "../assets/products/yeti.webp";
import tiger from "../assets/products/tiger.webp";
import gas from "../assets/products/gas.webp";
import venom from "../assets/products/venom.webp";
import dough from "../assets/products/dough.webp";
import lightning from "../assets/products/lightning.webp";
import trex from "../assets/products/trex.webp";
import buddha from "../assets/products/buddha.webp";
import portal from "../assets/products/portal.webp";
import mammoth from "../assets/products/mammoth.webp";
import spirit from "../assets/products/spirit.webp";
import gravity from "../assets/products/gravity.webp";
import pain from "../assets/products/pain.webp";
import dogblade from "../assets/products/dogblade.webp";
import fiendYeti from "../assets/products/fiend-yeti.webp";
import galaxyKit from "../assets/products/galaxy-kit.webp";
import emberedDrag from "../assets/products/embered-drag.webp";
import crimsonKit from "../assets/products/crimson-kit.webp";
import arcsteel from "../assets/products/arcsteel.webp";
import ruinic from "../assets/products/ruinic.webp";
import starlight from "../assets/products/starlight.webp";
import divinePortal from "../assets/products/divine-portal.webp";
import werewolf from "../assets/products/werewolf.webp";
import gpMoney from "../assets/products/gp-2x-money.webp";
import gpMastery from "../assets/products/gp-2x-mastery.webp";
import gpStorage from "../assets/products/gp-storage.webp";
import gpDarkBlade from "../assets/products/gp-dark-blade.webp";
import chromaticBox from "../assets/products/chromatic-box.webp";

export type Category = "fruit" | "special" | "gamepass" | "box";
export type Availability = "in_stock" | "low_stock" | "limited" | "out_of_stock";
export type ImageKind = "verified" | "upload" | "placeholder";

export interface Product {
  id: string;
  sku: string;
  name: string;
  officialName: string;
  category: Category;
  /** Current listed enquiry price. Currency display never writes this. */
  priceInr: number;
  /** Original catalogue INR from the inventory brief. Never rewritten by FX. */
  catalogueInr: number;
  /** Permanent version of a normal fruit. null = offered but not priced yet; absent = no permanent version. */
  permanentInr?: number | null;
  permanentAvailability?: Availability;
  image: string;
  imageKind: ImageKind;
  availability: Availability;
  description: string;
  featured: boolean;
  rarity: string;
  itemType: string;
  aliases: string[];
  order: number;
}

export const PLACEHOLDER_IMAGE = `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400">
  <rect width="400" height="400" fill="#0b0912"/>
  <rect x="28" y="28" width="344" height="344" rx="32" fill="none" stroke="#39f3ff" stroke-opacity="0.55" stroke-width="2" stroke-dasharray="7 8"/>
  <circle cx="200" cy="168" r="42" fill="none" stroke="#b26bff" stroke-width="3"/>
  <path d="M200 146 v44 M178 168 h44" stroke="#b26bff" stroke-width="3" stroke-linecap="round"/>
  <text x="200" y="268" text-anchor="middle" fill="#c9c3dc" font-family="Outfit,Arial,sans-serif" font-size="18" letter-spacing="3.5">ARTWORK SLOT</text>
  <text x="200" y="294" text-anchor="middle" fill="#8d86a6" font-family="Outfit,Arial,sans-serif" font-size="12" letter-spacing="1.4">REPLACE IN ADMIN</text>
</svg>`)}`;

export const AVAILABILITY_LABEL: Record<Availability, string> = {
  in_stock: "In stock",
  low_stock: "Low stock",
  limited: "Limited",
  out_of_stock: "Out of stock",
};

/**
 * Each object is one SKU. Dragon West and Dragon East are never merged.
 * Icons are the public in-game fruit / item artwork from the Blox Fruits wiki.
 */
export const SEED: Product[] = [
  {
    id: "dragon-west",
    sku: "BX-01",
    name: "Dragon West",
    officialName: "Dragon (West)",
    category: "fruit",
    priceInr: 2100,
    catalogueInr: 2100,
    permanentInr: 3521,
    permanentAvailability: "in_stock",
    image: dragonWest,
    imageKind: "verified",
    availability: "limited",
    description:
      "Western Dragon physical fruit, catalogued on its own card with the west-form icon — the fire-breathing green dragon cube, not the ringed east icon. Beast-type mythical.",
    featured: true,
    rarity: "Mythical",
    itemType: "Beast fruit",
    aliases: ["west dragon", "western dragon", "dragon (west)"],
    order: 1,
  },
  {
    id: "dragon-east",
    sku: "BX-02",
    name: "Dragon East",
    officialName: "Dragon (East)",
    category: "fruit",
    priceInr: 1800,
    catalogueInr: 1800,
    permanentInr: 3521,
    permanentAvailability: "in_stock",
    image: dragonEast,
    imageKind: "verified",
    availability: "limited",
    description:
      "Eastern Dragon physical fruit. Separate SKU from Dragon West, using the east icon with the golden orbital rings. Beast-type mythical. Price and stock are independent of the west listing.",
    featured: true,
    rarity: "Mythical",
    itemType: "Beast fruit",
    aliases: ["east dragon", "eastern dragon", "dragon (east)"],
    order: 2,
  },
  {
    id: "kitsune",
    sku: "BX-03",
    name: "Kitsune",
    officialName: "Kitsune",
    category: "fruit",
    priceInr: 450,
    catalogueInr: 450,
    permanentInr: 3019,
    permanentAvailability: "in_stock",
    image: kitsune,
    imageKind: "verified",
    availability: "in_stock",
    description:
      "Kitsune fruit with the blue fox-fire icon. Mythical beast. Listed alone — not bundled with Galaxy Kit or Crimson Kit, which are separate specials.",
    featured: true,
    rarity: "Mythical",
    itemType: "Beast fruit",
    aliases: ["kitsune fruit", "fox"],
    order: 3,
  },
  {
    id: "magnet",
    sku: "BX-04",
    name: "Magnet",
    officialName: "Magnet",
    category: "fruit",
    priceInr: 350,
    catalogueInr: 350,
    permanentInr: 1949,
    permanentAvailability: "in_stock",
    image: magnet,
    imageKind: "verified",
    availability: "low_stock",
    description:
      "Magnet fruit with the mechanical polarity icon — cannon housing, plus and minus plates, cyan cores. Mythical. Not the Arcsteel skin; that special has its own card.",
    featured: true,
    rarity: "Mythical",
    itemType: "Natural fruit",
    aliases: ["magnet fruit"],
    order: 4,
  },
  {
    id: "control",
    sku: "BX-05",
    name: "Control",
    officialName: "Control",
    category: "fruit",
    priceInr: 160,
    catalogueInr: 160,
    permanentInr: null,
    permanentAvailability: "out_of_stock",
    image: control,
    imageKind: "verified",
    availability: "in_stock",
    description:
      "Control fruit, circuit-cube icon with floating blocks. Mythical natural-type. Individual listing at the catalogue rupee price.",
    featured: false,
    rarity: "Mythical",
    itemType: "Natural fruit",
    aliases: ["control fruit"],
    order: 5,
  },
  {
    id: "yeti",
    sku: "BX-06",
    name: "Yeti",
    officialName: "Yeti",
    category: "fruit",
    priceInr: 160,
    catalogueInr: 160,
    permanentInr: 1821,
    permanentAvailability: "in_stock",
    image: yeti,
    imageKind: "verified",
    availability: "in_stock",
    description:
      "Yeti fruit, frost-beast icon with red eyes and horned helm. Mythical. Fiend Yeti is a different special and is not included here.",
    featured: false,
    rarity: "Mythical",
    itemType: "Beast fruit",
    aliases: ["yeti fruit"],
    order: 6,
  },
  {
    id: "tiger",
    sku: "BX-07",
    name: "Tiger",
    officialName: "Tiger",
    category: "fruit",
    priceInr: 160,
    catalogueInr: 160,
    permanentInr: 1824,
    permanentAvailability: "in_stock",
    image: tiger,
    imageKind: "verified",
    availability: "in_stock",
    description:
      "Tiger fruit, striped beast icon. Mythical. Werewolf is catalogued separately under specials.",
    featured: false,
    rarity: "Mythical",
    itemType: "Beast fruit",
    aliases: ["tiger fruit"],
    order: 7,
  },
  {
    id: "gas",
    sku: "BX-08",
    name: "Gas",
    officialName: "Gas",
    category: "fruit",
    priceInr: 90,
    catalogueInr: 90,
    permanentInr: 1579,
    permanentAvailability: "in_stock",
    image: gas,
    imageKind: "verified",
    availability: "in_stock",
    description:
      "Gas fruit, vapour-and-flame icon. Mythical elemental. Own card, own price.",
    featured: false,
    rarity: "Mythical",
    itemType: "Elemental fruit",
    aliases: ["gas fruit"],
    order: 8,
  },
  {
    id: "venom",
    sku: "BX-09",
    name: "Venom",
    officialName: "Venom",
    category: "fruit",
    priceInr: 180,
    catalogueInr: 180,
    permanentInr: 2200,
    permanentAvailability: "in_stock",
    image: venom,
    imageKind: "verified",
    availability: "in_stock",
    description:
      "Venom fruit, toxin-skull icon. Mythical. Listed individually at ₹180.",
    featured: false,
    rarity: "Mythical",
    itemType: "Natural fruit",
    aliases: ["venom fruit"],
    order: 9,
  },
  {
    id: "dough",
    sku: "BX-10",
    name: "Dough",
    officialName: "Dough",
    category: "fruit",
    priceInr: 45,
    catalogueInr: 45,
    permanentInr: 1629,
    permanentAvailability: "in_stock",
    image: dough,
    imageKind: "verified",
    availability: "in_stock",
    description:
      "Dough fruit, pastry icon. Mythical. A low-ticket listing, still its own card.",
    featured: false,
    rarity: "Mythical",
    itemType: "Elemental fruit",
    aliases: ["dough fruit"],
    order: 10,
  },
  {
    id: "lightning",
    sku: "BX-11",
    name: "Lightning",
    officialName: "Lightning",
    category: "fruit",
    priceInr: 35,
    catalogueInr: 35,
    permanentInr: 1449,
    permanentAvailability: "in_stock",
    image: lightning,
    imageKind: "verified",
    availability: "in_stock",
    description:
      "Lightning fruit with the in-game storm-cube icon. Not grouped with any other elemental. Catalogue price ₹35.",
    featured: false,
    rarity: "Legendary",
    itemType: "Elemental fruit",
    aliases: ["lightning fruit"],
    order: 11,
  },
  {
    id: "trex",
    sku: "BX-12",
    name: "T-Rex",
    officialName: "T-Rex",
    category: "fruit",
    priceInr: 35,
    catalogueInr: 35,
    permanentInr: 1279,
    permanentAvailability: "in_stock",
    image: trex,
    imageKind: "verified",
    availability: "in_stock",
    description:
      "T-Rex fruit, fossil-skull icon. Mythical beast. Separate from Mammoth and every other beast fruit.",
    featured: false,
    rarity: "Mythical",
    itemType: "Beast fruit",
    aliases: ["trex", "t rex", "tyrannosaurus"],
    order: 12,
  },
  {
    id: "buddha",
    sku: "BX-13",
    name: "Buddha",
    officialName: "Buddha",
    category: "fruit",
    priceInr: 20,
    catalogueInr: 20,
    permanentInr: 1065,
    permanentAvailability: "in_stock",
    image: buddha,
    imageKind: "verified",
    availability: "in_stock",
    description:
      "Buddha fruit, golden scarf icon. Mythical. Own listing at the catalogue rupee price.",
    featured: false,
    rarity: "Mythical",
    itemType: "Beast fruit",
    aliases: ["buddha fruit"],
    order: 13,
  },
  {
    id: "portal",
    sku: "BX-14",
    name: "Portal",
    officialName: "Portal",
    category: "fruit",
    priceInr: 20,
    catalogueInr: 20,
    permanentInr: 1339,
    permanentAvailability: "in_stock",
    image: portal,
    imageKind: "verified",
    availability: "in_stock",
    description:
      "Portal fruit, rift icon. Mythical. Divine Portal is a different special and is not included in this card.",
    featured: false,
    rarity: "Legendary",
    itemType: "Natural fruit",
    aliases: ["portal fruit"],
    order: 14,
  },
  {
    id: "mammoth",
    sku: "BX-15",
    name: "Mammoth",
    officialName: "Mammoth",
    category: "fruit",
    priceInr: 20,
    catalogueInr: 20,
    permanentInr: 1274,
    permanentAvailability: "in_stock",
    image: mammoth,
    imageKind: "verified",
    availability: "in_stock",
    description:
      "Mammoth fruit, tusked beast icon. Mythical. Individual card.",
    featured: false,
    rarity: "Mythical",
    itemType: "Beast fruit",
    aliases: ["mammoth fruit"],
    order: 15,
  },
  {
    id: "spirit",
    sku: "BX-16",
    name: "Spirit",
    officialName: "Spirit",
    category: "fruit",
    priceInr: 20,
    catalogueInr: 20,
    permanentInr: 1599,
    permanentAvailability: "in_stock",
    image: spirit,
    imageKind: "verified",
    availability: "in_stock",
    description:
      "Spirit fruit, split light-and-dark icon. Mythical. Own listing.",
    featured: false,
    rarity: "Mythical",
    itemType: "Natural fruit",
    aliases: ["spirit fruit"],
    order: 16,
  },
  {
    id: "gravity",
    sku: "BX-17",
    name: "Gravity",
    officialName: "Gravity",
    category: "fruit",
    priceInr: 20,
    catalogueInr: 20,
    permanentInr: 1412,
    permanentAvailability: "in_stock",
    image: gravity,
    imageKind: "verified",
    availability: "in_stock",
    description:
      "Gravity fruit, orbiting-mass icon. Mythical. Starlight is the chromatic special, listed separately.",
    featured: false,
    rarity: "Mythical",
    itemType: "Natural fruit",
    aliases: ["gravity fruit"],
    order: 17,
  },
  {
    id: "pain",
    sku: "BX-18",
    name: "Pain",
    officialName: "Pain",
    category: "fruit",
    priceInr: 20,
    catalogueInr: 20,
    permanentInr: 1394,
    permanentAvailability: "in_stock",
    image: pain,
    imageKind: "verified",
    availability: "in_stock",
    description:
      "Pain fruit, blush icon. Mythical. Own card at ₹20.",
    featured: false,
    rarity: "Mythical",
    itemType: "Natural fruit",
    aliases: ["pain fruit"],
    order: 18,
  },
  {
    id: "dogblade",
    sku: "BX-19",
    name: "Dogblade",
    officialName: "Dog Blade",
    category: "special",
    priceInr: 1300,
    catalogueInr: 1300,
    image: dogblade,
    imageKind: "verified",
    availability: "low_stock",
    description:
      "Dog Blade sword, using the in-game blade artwork. Special item, not a fruit.",
    featured: true,
    rarity: "Limited",
    itemType: "Sword",
    aliases: ["dog blade", "dogblade sword"],
    order: 19,
  },
  {
    id: "fiend-yeti",
    sku: "BX-20",
    name: "Fiend Yeti",
    officialName: "Fiend (Yeti)",
    category: "special",
    priceInr: 900,
    catalogueInr: 900,
    image: fiendYeti,
    imageKind: "verified",
    availability: "in_stock",
    description:
      "Fiend Yeti mutation with the crimson oni-yeti icon. Not the base Yeti fruit and not the Runic skin (see Ruinic).",
    featured: false,
    rarity: "Limited",
    itemType: "Mutation",
    aliases: ["fiend", "fiend yeti mutation"],
    order: 20,
  },
  {
    id: "galaxy-kit",
    sku: "BX-21",
    name: "Galaxy Kit",
    officialName: "Galaxy Empyrean Kitsune",
    category: "special",
    priceInr: 6000,
    catalogueInr: 6000,
    image: galaxyKit,
    imageKind: "verified",
    availability: "limited",
    description:
      "Galaxy Empyrean Kitsune chromatic kit. Starfield kitsune icon — distinct from base Kitsune and from Crimson Kit. Highest special on the desk.",
    featured: true,
    rarity: "Chromatic",
    itemType: "Kit / skin",
    aliases: ["galaxy empyrean", "galaxy kitsune", "empyrean galaxy"],
    order: 21,
  },
  {
    id: "embered-drag",
    sku: "BX-22",
    name: "Embered Drag",
    officialName: "Ember Dragon (West)",
    category: "special",
    priceInr: 5000,
    catalogueInr: 5000,
    image: emberedDrag,
    imageKind: "verified",
    availability: "low_stock",
    description:
      "Ember Dragon west fruit icon — black scales and ember breath. Not Dragon West and not Dragon East. Own special listing.",
    featured: true,
    rarity: "Chromatic",
    itemType: "Skin fruit",
    aliases: ["ember dragon", "ember west", "embered dragon", "ember"],
    order: 22,
  },
  {
    id: "crimson-kit",
    sku: "BX-23",
    name: "Crimson Kit",
    officialName: "Crimson Empyrean Kitsune",
    category: "special",
    priceInr: 5000,
    catalogueInr: 5000,
    image: crimsonKit,
    imageKind: "verified",
    availability: "limited",
    description:
      "Crimson Empyrean Kitsune kit with the white-and-crimson fox-fire icon. Separate from Galaxy Kit and from base Kitsune.",
    featured: true,
    rarity: "Mythical",
    itemType: "Kit / skin",
    aliases: ["crimson empyrean", "crimson kitsune", "empyrean"],
    order: 23,
  },
  {
    id: "arcsteel",
    sku: "BX-24",
    name: "Arcsteel",
    officialName: "Arcsteel Magnet",
    category: "special",
    priceInr: 2500,
    catalogueInr: 2500,
    image: arcsteel,
    imageKind: "verified",
    availability: "in_stock",
    description:
      "Arcsteel Magnet chromatic. Red-and-gold magnet icon, distinct from the base Magnet fruit card.",
    featured: true,
    rarity: "Chromatic",
    itemType: "Skin fruit",
    aliases: ["arcsteel magnet"],
    order: 24,
  },
  {
    id: "ruinic",
    sku: "BX-25",
    name: "Ruinic",
    officialName: "Runic Fiend",
    category: "special",
    priceInr: 1800,
    catalogueInr: 1800,
    image: ruinic,
    imageKind: "verified",
    availability: "limited",
    description:
      "Runic Fiend chromatic — crystal-violet fiend icon. Catalogued here as Ruinic, separate from Fiend Yeti.",
    featured: false,
    rarity: "Chromatic",
    itemType: "Skin fruit",
    aliases: ["runic", "runic fiend", "runic yeti"],
    order: 25,
  },
  {
    id: "starlight",
    sku: "BX-26",
    name: "Starlight",
    officialName: "Starlight Gravity",
    category: "special",
    priceInr: 250,
    catalogueInr: 250,
    image: starlight,
    imageKind: "verified",
    availability: "in_stock",
    description:
      "Starlight Gravity chromatic with the gilded gravity icon. Not the base Gravity fruit.",
    featured: false,
    rarity: "Limited",
    itemType: "Skin fruit",
    aliases: ["starlight gravity"],
    order: 26,
  },
  {
    id: "divine-portal",
    sku: "BX-27",
    name: "Divine Portal",
    officialName: "Divine Portal",
    category: "special",
    priceInr: 1700,
    catalogueInr: 1700,
    image: divinePortal,
    imageKind: "verified",
    availability: "in_stock",
    description:
      "Divine Portal chromatic, gilded rift icon. Separate from the base Portal fruit listing.",
    featured: false,
    rarity: "Limited",
    itemType: "Skin fruit",
    aliases: ["divine portal skin"],
    order: 27,
  },
  {
    id: "werewolf",
    sku: "BX-28",
    name: "Werewolf",
    officialName: "Werewolf",
    category: "special",
    priceInr: 800,
    catalogueInr: 800,
    image: werewolf,
    imageKind: "verified",
    availability: "in_stock",
    description:
      "Werewolf mutation, wolf-beast icon with violet charge. Not the Tiger fruit. Own special card.",
    featured: false,
    rarity: "Limited",
    itemType: "Mutation",
    aliases: ["werewolf fruit", "werewolf mutation"],
    order: 28,
  },
  {
    id: "gp-2x-money",
    sku: "BX-29",
    name: "2x Money",
    officialName: "2x Money",
    category: "gamepass",
    priceInr: 350,
    catalogueInr: 350,
    image: gpMoney,
    imageKind: "verified",
    availability: "in_stock",
    description:
      "Doubles the money you earn in Blox Fruits, permanently.",
    featured: false,
    rarity: "Gamepass",
    itemType: "Permanent perk",
    aliases: ["double money", "gamepass"],
    order: 29,
  },
  {
    id: "gp-2x-mastery",
    sku: "BX-30",
    name: "2x Mastery",
    officialName: "2x Mastery",
    category: "gamepass",
    priceInr: 350,
    catalogueInr: 350,
    image: gpMastery,
    imageKind: "verified",
    availability: "in_stock",
    description:
      "Doubles the mastery you earn on fruits, swords and fighting styles, permanently.",
    featured: false,
    rarity: "Gamepass",
    itemType: "Permanent perk",
    aliases: ["double mastery", "gamepass"],
    order: 30,
  },
  {
    id: "gp-storage",
    sku: "BX-31",
    name: "+1 Storage",
    officialName: "+1 Fruit Storage",
    category: "gamepass",
    priceInr: 360,
    catalogueInr: 360,
    image: gpStorage,
    imageKind: "verified",
    availability: "in_stock",
    description:
      "Adds one more storage slot for each fruit in your inventory.",
    featured: false,
    rarity: "Gamepass",
    itemType: "Permanent perk",
    aliases: ["fruit storage", "gamepass"],
    order: 31,
  },
  {
    id: "gp-dark-blade",
    sku: "BX-32",
    name: "Dark Blade",
    officialName: "Dark Blade",
    category: "gamepass",
    priceInr: 930,
    catalogueInr: 930,
    image: gpDarkBlade,
    imageKind: "verified",
    availability: "in_stock",
    description:
      "The Dark Blade sword gamepass.",
    featured: false,
    rarity: "Gamepass",
    itemType: "Permanent perk",
    aliases: ["yoru", "gamepass"],
    order: 32,
  },
  {
    id: "box-1",
    sku: "BX-33",
    name: "Chromatic Box 1x Spin",
    officialName: "Chromatic Box",
    category: "box",
    priceInr: 210,
    catalogueInr: 210,
    image: chromaticBox,
    imageKind: "verified",
    availability: "in_stock",
    description:
      "One chromatic box spin. The skin you get is random and set by the game.",
    featured: false,
    rarity: "Chromatic",
    itemType: "Random skin box",
    aliases: ["1x spin", "chromatic"],
    order: 33,
  },
  {
    id: "box-3",
    sku: "BX-34",
    name: "Chromatic Box 3x Spin",
    officialName: "Chromatic Box",
    category: "box",
    priceInr: 450,
    catalogueInr: 450,
    image: chromaticBox,
    imageKind: "verified",
    availability: "in_stock",
    description:
      "Three chromatic box spins. The skins you get are random and set by the game.",
    featured: false,
    rarity: "Chromatic",
    itemType: "Random skin box",
    aliases: ["3x spin", "chromatic"],
    order: 34,
  },
  {
    id: "box-10",
    sku: "BX-35",
    name: "Chromatic Box 10x Spin",
    officialName: "Chromatic Box",
    category: "box",
    priceInr: 1250,
    catalogueInr: 1250,
    image: chromaticBox,
    imageKind: "verified",
    availability: "in_stock",
    description:
      "Ten chromatic box spins. The skins you get are random and set by the game.",
    featured: false,
    rarity: "Chromatic",
    itemType: "Random skin box",
    aliases: ["10x spin", "chromatic"],
    order: 35,
  },
  {
    id: "box-50",
    sku: "BX-36",
    name: "Chromatic Box 50x Spin",
    officialName: "Chromatic Box",
    category: "box",
    priceInr: 5640,
    catalogueInr: 5640,
    image: chromaticBox,
    imageKind: "verified",
    availability: "in_stock",
    description:
      "Fifty chromatic box spins. The skins you get are random and set by the game.",
    featured: false,
    rarity: "Chromatic",
    itemType: "Random skin box",
    aliases: ["50x spin", "chromatic"],
    order: 36,
  },
];

export function getSeed(id: string): Product | undefined {
  return SEED.find((item) => item.id === id);
}

export function nextCustomSku(existing: Product[]): string {
  const nums = existing
    .map((item) => {
      const match = item.sku.match(/^BX-C-(\d+)$/);
      return match ? Number(match[1]) : 0;
    })
    .filter((n) => n > 0);
  const next = (nums.length ? Math.max(...nums) : 0) + 1;
  return `BX-C-${String(next).padStart(2, "0")}`;
}

export const CATEGORY_LABEL: Record<Category, string> = {
  fruit: "Fruit",
  special: "Special",
  gamepass: "Gamepass",
  box: "Chromatic box",
};

/* -------------------------------------------- physical / permanent fruits -- */

export type Variant = "physical" | "permanent";

/** Permanent fruits are cart lines of their own: "kitsune" is physical, "kitsune:perm" permanent. */
const PERM = ":perm";
export const isPermanentId = (id: string) => id.endsWith(PERM);
export const baseId = (id: string) => (isPermanentId(id) ? id.slice(0, -PERM.length) : id);

export const hasPermanent = (product: Product) =>
  product.category === "fruit" && product.permanentInr !== undefined;

export const permanentPriced = (product: Product) =>
  typeof product.permanentInr === "number" && product.permanentInr > 0;

/** The product as it is sold in one version, with that version's own price and stock. */
export function asVariant(product: Product, variant: Variant): Product {
  if (variant === "physical" || !hasPermanent(product)) return product;
  const seed = getSeed(product.id);
  const price = permanentPriced(product) ? (product.permanentInr as number) : NaN;
  return {
    ...product,
    id: `${product.id}${PERM}`,
    name: `${product.name} (Permanent)`,
    priceInr: price,
    catalogueInr: seed?.permanentInr ?? price,
    // A version with no price can never be sold, whatever its stock setting says.
    availability: Number.isFinite(price) ? (product.permanentAvailability ?? "in_stock") : "out_of_stock",
  };
}

/** Finds the product, in the right version, behind a cart line id. */
export function resolveItem(id: string, products: Product[]): Product | undefined {
  const product = products.find((item) => item.id === baseId(id));
  if (!product) return undefined;
  if (!isPermanentId(id)) return product;
  return hasPermanent(product) ? asVariant(product, "permanent") : undefined;
}

/**
 * How a line reaches the customer:
 *   permanent — added to the Roblox account within 3-4 hours
 *   username  — gamepasses and boxes, sent to the Roblox account
 *   ticket    — physical items, handed over through a Discord ticket
 */
export type Delivery = "permanent" | "username" | "ticket";
export function deliveryOf(id: string, category: Category): Delivery {
  if (isPermanentId(id)) return "permanent";
  return category === "gamepass" || category === "box" ? "username" : "ticket";
}
