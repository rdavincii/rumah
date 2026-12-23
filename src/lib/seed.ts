// Sample household data. Usage history is simulated over the last ~100 days
// so predictions, spending charts and chore history have something to show.
import { addDays, isoDate } from './dates';
import { newId, round } from './ops';
import { emptyTables, type Category, type Chore, type ChoreLog, type Item, type ItemEvent, type Location, type Member, type Op, type Purchase, type ShoppingEntry, type Tables } from './types';
import type { FoodRow } from './food/types';

const MEMBER_COLORS = ['#0f5e5c', '#c2410c', '#7c3aed', '#be185d', '#2563eb', '#4d7c0f'];

export function memberColor(i: number): string {
  return MEMBER_COLORS[i % MEMBER_COLORS.length]!;
}

export const DEFAULT_LOCATIONS = [
  'Kitchen cabinet',
  'Fridge',
  'Freezer',
  'Store room',
  'Bathroom',
  'Vanity',
  'Laundry area',
  'Under sink',
];

// name | brand | category | location | unit | pack (qty per purchase) | low | step | days per unit | price per unit (RM) | store | shelf life days
type Spec = [string, string, Category, string, string, number, number, number, number, number, string, number?];

const SPECS: Spec[] = [
  // Pantry
  ['Beras wangi (rice)', 'Jasmine', 'pantry', 'Store room', 'kg', 10, 2, 1, 3.3, 3.6, "Lotus's"],
  ['Minyak masak (cooking oil)', 'Saji', 'pantry', 'Kitchen cabinet', 'kg', 5, 1, 0.5, 12, 6.9, 'Mydin'],
  ['Gula pasir (sugar)', 'Gula Prai', 'pantry', 'Kitchen cabinet', 'kg', 2, 0.5, 0.5, 14, 2.85, '99 Speedmart'],
  ['Garam (salt)', 'Adabi', 'pantry', 'Kitchen cabinet', 'pack', 1, 0, 1, 60, 1.2, '99 Speedmart'],
  ['Tepung gandum (flour)', 'Blue Key', 'pantry', 'Kitchen cabinet', 'kg', 1, 0, 0.5, 25, 2.7, 'Mydin'],
  ['Kicap manis', 'Habhal', 'pantry', 'Kitchen cabinet', 'bottle', 1, 0, 1, 30, 4.5, 'Mydin'],
  ['Sos cili', 'Life', 'pantry', 'Kitchen cabinet', 'bottle', 2, 0, 1, 25, 5.2, "Lotus's"],
  ['Maggi kari (5-pack)', 'Maggi', 'pantry', 'Kitchen cabinet', 'pack', 2, 0, 1, 10, 6.5, '99 Speedmart'],
  ['Sardin', 'Ayam Brand', 'pantry', 'Kitchen cabinet', 'can', 4, 1, 1, 9, 6.8, "Lotus's"],
  ['Santan kotak', 'Kara', 'pantry', 'Kitchen cabinet', 'box', 4, 1, 1, 6, 2.6, 'Mydin'],
  ['Ikan bilis', '', 'pantry', 'Fridge', 'pack', 1, 0, 1, 21, 12, 'Pasar'],
  // Beverages
  ['Milo 1kg', 'Nestlé', 'beverages', 'Kitchen cabinet', 'pack', 1, 0, 1, 18, 19.9, "Lotus's"],
  ['Nescafé Classic', 'Nescafé', 'beverages', 'Kitchen cabinet', 'jar', 1, 0, 1, 30, 16.5, "Lotus's"],
  ['Teh Boh', 'Boh', 'beverages', 'Kitchen cabinet', 'box', 1, 0, 1, 20, 7.9, 'Mydin'],
  ['Susu segar (fresh milk) 1L', 'Dutch Lady', 'beverages', 'Fridge', 'bottle', 2, 1, 1, 3, 7.5, 'Jaya Grocer', 10],
  ['Mineral water 1.5L', 'Spritzer', 'beverages', 'Store room', 'bottle', 12, 4, 1, 1, 1.6, '99 Speedmart'],
  // Fresh
  ['Telur ayam (eggs)', '', 'fresh', 'Fridge', 'egg', 30, 6, 2, 0.5, 0.43, 'Pasar', 21],
  ['Roti Gardenia', 'Gardenia', 'fresh', 'Kitchen cabinet', 'loaf', 1, 0, 1, 4, 4.3, '99 Speedmart', 5],
  ['Bawang merah (shallots)', '', 'fresh', 'Kitchen cabinet', 'kg', 1, 0.25, 0.25, 10, 8, 'Pasar', 30],
  ['Bawang putih (garlic)', '', 'fresh', 'Kitchen cabinet', 'kg', 0.5, 0.1, 0.1, 25, 9, 'Pasar', 45],
  // Frozen
  ['Ayam (whole chicken)', '', 'frozen', 'Freezer', 'kg', 2, 0.5, 1, 3.5, 9.5, 'Pasar', 90],
  ['Chicken nuggets', 'Ayamas', 'frozen', 'Freezer', 'pack', 1, 0, 1, 14, 12.9, "Lotus's", 120],
  // Cleaning
  ['Dishwashing liquid', 'Sunlight', 'cleaning', 'Under sink', 'bottle', 1, 0, 1, 21, 8.9, 'Mydin'],
  ['Floor cleaner', 'Dettol', 'cleaning', 'Under sink', 'bottle', 1, 0, 1, 45, 13.9, 'Mydin'],
  ['Bleach', 'Clorox', 'cleaning', 'Under sink', 'bottle', 1, 0, 1, 60, 7.5, 'Mydin'],
  ['Toilet cleaner', 'Harpic', 'cleaning', 'Bathroom', 'bottle', 1, 0, 1, 40, 9.9, "Lotus's"],
  ['Garbage bags', 'Eco', 'cleaning', 'Under sink', 'roll', 3, 1, 1, 10, 4.5, '99 Speedmart'],
  ['Toilet tissue', 'Premier', 'cleaning', 'Store room', 'roll', 10, 3, 1, 2.5, 1.8, "Lotus's"],
  ['Kitchen towel', 'Scott', 'cleaning', 'Kitchen cabinet', 'roll', 2, 0, 1, 12, 3.9, "Lotus's"],
  ['Dish sponge', 'Scotch-Brite', 'cleaning', 'Under sink', 'piece', 3, 1, 1, 14, 1.5, 'Mydin'],
  // Laundry
  ['Laundry detergent', 'Breeze', 'laundry', 'Laundry area', 'bottle', 1, 0, 1, 30, 32.9, "Lotus's"],
  ['Fabric softener', 'Downy', 'laundry', 'Laundry area', 'bottle', 1, 0, 1, 35, 18.9, "Lotus's"],
  // Bath
  ['Shower gel', 'Lifebuoy', 'bath', 'Bathroom', 'bottle', 1, 0, 1, 25, 15.9, 'Watsons'],
  ['Shampoo', 'Head & Shoulders', 'bath', 'Bathroom', 'bottle', 1, 0, 1, 40, 22.9, 'Watsons'],
  ['Conditioner', 'Pantene', 'bath', 'Bathroom', 'bottle', 1, 0, 1, 50, 21.9, 'Watsons'],
  ['Toothpaste', 'Colgate', 'bath', 'Bathroom', 'tube', 2, 0, 1, 28, 7.9, 'Guardian'],
  ['Toothbrush', 'Oral-B', 'bath', 'Bathroom', 'piece', 4, 1, 1, 45, 4.5, 'Guardian'],
  ['Hand soap', 'Dettol', 'bath', 'Bathroom', 'bottle', 1, 0, 1, 30, 9.5, 'Guardian'],
  ['Mouthwash', 'Listerine', 'bath', 'Bathroom', 'bottle', 1, 0, 1, 40, 19.9, 'Watsons'],
  ['Deodorant', 'Rexona', 'bath', 'Vanity', 'stick', 1, 0, 1, 60, 13.9, 'Watsons'],
  ['Razor cartridges', 'Gillette', 'bath', 'Bathroom', 'piece', 4, 1, 1, 14, 9, 'Watsons'],
  ['Cotton buds', "Johnson's", 'bath', 'Vanity', 'pack', 1, 0, 1, 90, 4.9, 'Guardian'],
  // Skincare
  ['Facial cleanser', 'Cetaphil', 'skincare', 'Vanity', 'bottle', 1, 0, 1, 75, 59.9, 'Watsons'],
  ['Hydrating toner', 'Hada Labo', 'skincare', 'Vanity', 'bottle', 1, 0, 1, 90, 45.9, 'Watsons'],
  ['Niacinamide serum', 'The Ordinary', 'skincare', 'Vanity', 'bottle', 1, 0, 1, 70, 39, 'Sephora'],
  ['Moisturising cream', 'CeraVe', 'skincare', 'Vanity', 'tub', 1, 0, 1, 80, 69.9, 'Guardian'],
  ['Sunscreen SPF50', 'Bioré UV Aqua Rich', 'skincare', 'Vanity', 'tube', 1, 0, 1, 40, 39.9, 'Watsons'],
  ['Micellar water', 'Garnier', 'skincare', 'Vanity', 'bottle', 1, 0, 1, 60, 25.9, 'Guardian'],
  ['Lip balm', 'Nivea', 'skincare', 'Vanity', 'stick', 1, 0, 1, 45, 9.9, 'Guardian'],
  ['Body lotion', 'Vaseline', 'skincare', 'Bathroom', 'bottle', 1, 0, 1, 45, 19.9, 'Watsons'],
  ['Sheet mask', 'Mediheal', 'skincare', 'Vanity', 'piece', 10, 2, 1, 4, 3.5, 'Watsons'],
  // Household
  ['AA batteries', 'Energizer', 'household', 'Store room', 'piece', 8, 2, 1, 30, 2.5, "Lotus's"],
  ['Mosquito spray', 'Ridsect', 'household', 'Store room', 'can', 1, 0, 1, 45, 12.9, 'Mydin'],
  ['Air freshener', 'Glade', 'household', 'Bathroom', 'can', 1, 0, 1, 40, 10.9, 'Mydin'],
];

// [name, area, frequencyDays, rotate]
const CHORES: [string, string, number, boolean][] = [
  ['Take out trash', 'Kitchen', 2, true],
  ['Wash dishes', 'Kitchen', 1, true],
  ['Wipe counter & stove', 'Kitchen', 1, false],
  ['Sweep & mop floor', 'Whole house', 7, true],
  ['Vacuum sofa & carpet', 'Living room', 7, false],
  ['Laundry: wash & hang', 'Laundry', 3, true],
  ['Fold & put away clothes', 'Bedroom', 3, false],
  ['Clean bathroom & toilet', 'Bathroom', 7, true],
  ['Change bedsheets', 'Bedroom', 14, false],
  ['Water plants', 'Garden', 2, false],
  ['Clean out fridge', 'Kitchen', 30, false],
  ['Wash car', 'Porch', 14, false],
  ['Clean aircon filter', 'Bedroom', 30, false],
  ['Dust fans & shelves', 'Living room', 14, false],
  ['Pay utility bills (TNB, Air, Unifi)', 'Admin', 30, false],
];

/** Small deterministic PRNG so sample data is stable between runs. */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildMembers(names: string[]): Member[] {
  const clean = names.map((n) => n.trim()).filter(Boolean);
  return (clean.length ? clean : ['Me']).map((name, i) => ({ id: newId(), name, color: memberColor(i) }));
}

export function buildLocations(names: string[] = DEFAULT_LOCATIONS): Location[] {
  return names.map((name) => ({ id: newId(), name }));
}

export function buildSampleData(members: Member[], now: Date = new Date(), historyDays = 100): Tables {
  const rnd = mulberry32(20261216);
  const pick = <T,>(arr: T[]): T => arr[Math.floor(rnd() * arr.length)]!;
  const locations = buildLocations();
  const locId = new Map(locations.map((l) => [l.name, l.id]));
  const memberIds = members.map((m) => m.id);

  const items: Item[] = [];
  const events: ItemEvent[] = [];
  const purchases: Purchase[] = [];
  const start = addDays(now, -historyDays);

  for (const [name, brand, category, loc, unit, pack, low, step, daysPerUnit, price, store, shelf] of SPECS) {
    const id = newId();
    const rate = (1 / daysPerUnit) * (0.8 + rnd() * 0.4);
    // Some items stop being restocked near the end, so they show up as low / out.
    const stopBuyingDays = rnd() < 0.28 ? 6 + Math.floor(rnd() * 10) : 0;
    let qty = 0;
    let acc = 0;
    let expiry: string | undefined;

    const buy = (day: Date) => {
      qty = round(qty + pack);
      const at = new Date(day);
      at.setHours(10 + Math.floor(rnd() * 9), Math.floor(rnd() * 60));
      if (at.getTime() > now.getTime()) at.setTime(now.getTime() - 2 * 3_600_000);
      const memberId = pick(memberIds);
      const unitPrice = round(price * (0.92 + rnd() * 0.16), 2);
      events.push({ id: newId(), itemId: id, type: 'bought', qty: pack, memberId, at: at.toISOString() });
      purchases.push({
        id: newId(),
        itemId: id,
        name,
        category,
        qty: pack,
        unitPrice,
        total: round(unitPrice * pack, 2),
        store,
        date: isoDate(at),
        memberId,
      });
      if (shelf) expiry = isoDate(addDays(at, shelf));
    };

    // Start partway through a pack so not everything was bought on day one.
    buy(addDays(start, -Math.floor(rnd() * Math.min(daysPerUnit * pack, 30))));
    qty = round(pack * (0.3 + rnd() * 0.7));

    for (let d = 1; d <= historyDays; d++) {
      const day = addDays(start, d);
      acc += rate * (0.5 + rnd());
      while (acc >= step && qty > 0) {
        const used = Math.min(step, qty);
        acc -= step;
        qty = round(qty - used);
        const at = new Date(day);
        at.setHours(7 + Math.floor(rnd() * 15), Math.floor(rnd() * 60));
        if (at.getTime() > now.getTime()) at.setTime(now.getTime() - 3_600_000);
        events.push({
          id: newId(),
          itemId: id,
          type: qty <= 0 ? 'finished' : 'used',
          qty: used,
          memberId: pick(memberIds),
          at: at.toISOString(),
        });
      }
      const daysToEnd = historyDays - d;
      if (qty <= low && daysToEnd >= stopBuyingDays && rnd() < 0.75) buy(day);
    }

    items.push({
      id,
      name,
      brand: brand || undefined,
      category,
      locationId: locId.get(loc),
      unit,
      qty: round(qty),
      lowThreshold: low,
      useStep: step,
      lifetimeDays: daysPerUnit >= 7 ? daysPerUnit : undefined,
      expiryDate: qty > 0 ? expiry : undefined,
      defaultStore: store,
      defaultPrice: price,
      createdAt: start.toISOString(),
    });
  }

  const chores: Chore[] = [];
  const choreLog: ChoreLog[] = [];
  CHORES.forEach(([name, area, freq, rotate], i) => {
    const id = newId();
    const lastDoneDaysAgo = Math.floor(rnd() * (freq + (rnd() < 0.3 ? 3 : 0)));
    const lastDone = addDays(now, -lastDoneDaysAgo);
    lastDone.setHours(9 + Math.floor(rnd() * 10));
    for (let k = 0; k < 3; k++) {
      const at = addDays(lastDone, -freq * k);
      choreLog.push({ id: newId(), choreId: id, memberId: memberIds[(i + k) % memberIds.length], at: at.toISOString() });
    }
    chores.push({
      id,
      name,
      area,
      frequencyDays: freq,
      rotate: rotate && memberIds.length > 1,
      assigneeId: rotate || memberIds.length === 1 ? memberIds[i % memberIds.length] : undefined,
      lastDone: lastDone.toISOString(),
      nextDue: isoDate(addDays(lastDone, freq)),
    });
  });

  const shopping: ShoppingEntry[] = [
    { id: newId(), text: 'Cili padi', qty: 1, store: 'Pasar', createdAt: now.toISOString(), addedBy: memberIds[0] },
    { id: newId(), text: 'Daun pandan', qty: 1, store: 'Pasar', createdAt: now.toISOString(), addedBy: memberIds[0] },
  ];

  const foods: FoodRow[] = buildSampleRecipes();

  return { ...emptyTables(), members, locations, items, events, purchases, receipts: [], shopping, chores, choreLog, foods };
}

/** Sample Malaysian home-cooked recipes with full ingredient macros so Recipes is populated out of the box. */
export function buildSampleRecipes(memberId = ''): FoodRow[] {
  return [
    {
      id: 'sample-recipe-nasi-goreng-kampung',
      memberId,
      key: 'recipe-nasi-goreng-kampung',
      name: 'Nasi Goreng Kampung',
      aliases: ['nasi goreng kampung rumah', 'home fried rice'],
      serving: '1 serving',
      kcal: 515,
      proteinG: 21.5,
      carbsG: 58,
      fatG: 21,
      kcalLow: 438,
      kcalHigh: 592,
      mine: true,
      note: 'Recipe: 4 ingredients, makes 1 serving. Estimated from ingredient macros.',
      ingredients: [
        { name: 'Nasi putih (cooked rice)', qty: 2, unit: 'senduk', n: 1, serving: '2 senduk (160g)', servingG: 160, kcal: 208, proteinG: 4.3, carbsG: 45, fatG: 0.4 },
        { name: 'Telur ayam (egg)', qty: 1, serving: '1 egg (50g)', servingG: 50, kcal: 72, proteinG: 6.3, carbsG: 0.4, fatG: 4.8 },
        { name: 'Ikan bilis goreng', qty: 30, unit: 'g', n: 1, serving: '30g', servingG: 30, kcal: 115, proteinG: 10.9, carbsG: 2.6, fatG: 6.8 },
        { name: 'Minyak masak (cooking oil)', qty: 1, unit: 'tbsp', n: 1, serving: '1 tbsp (15ml)', servingG: 15, kcal: 120, proteinG: 0, carbsG: 0, fatG: 14 },
      ],
    },
    {
      id: 'sample-recipe-maggi-kari-telur',
      memberId,
      key: 'recipe-maggi-kari-telur',
      name: 'Maggi Kari Telur',
      aliases: ['maggi kari telur', 'maggi telur'],
      serving: '1 serving',
      kcal: 422,
      proteinG: 14.3,
      carbsG: 49.4,
      fatG: 18.8,
      kcalLow: 359,
      kcalHigh: 485,
      mine: true,
      note: 'Recipe: 2 ingredients, makes 1 serving. Estimated from ingredient macros.',
      ingredients: [
        { name: 'Maggi Kari (1 pack)', qty: 1, serving: '1 pack (79g)', servingG: 79, kcal: 350, proteinG: 8, carbsG: 49, fatG: 14 },
        { name: 'Telur ayam (egg)', qty: 1, serving: '1 egg (50g)', servingG: 50, kcal: 72, proteinG: 6.3, carbsG: 0.4, fatG: 4.8 },
      ],
    },
    {
      id: 'sample-recipe-sardin-masak-sambal',
      memberId,
      key: 'recipe-sardin-masak-sambal',
      name: 'Sardin Masak Sambal & Nasi',
      aliases: ['nasi sardin', 'sardin sambal'],
      serving: '1 serving',
      kcal: 468,
      proteinG: 24.8,
      carbsG: 51,
      fatG: 17.4,
      kcalLow: 398,
      kcalHigh: 538,
      mine: true,
      note: 'Recipe: 3 ingredients, makes 2 servings. Estimated from ingredient macros.',
      ingredients: [
        { name: 'Sardin Ayam Brand (1 can)', qty: 1, serving: '1 can (230g)', servingG: 230, kcal: 340, proteinG: 41, carbsG: 6, fatG: 17 },
        { name: 'Nasi putih (cooked rice)', qty: 4, unit: 'senduk', n: 2, serving: '2 senduk (160g)', servingG: 160, kcal: 416, proteinG: 8.6, carbsG: 90, fatG: 0.8 },
        { name: 'Minyak & bawang tumis', qty: 1.5, unit: 'tbsp', n: 1.5, serving: '1 tbsp (15ml)', servingG: 15, kcal: 180, proteinG: 0, carbsG: 6, fatG: 17 },
      ],
    },
    {
      id: 'sample-recipe-roti-telur-separuh-masak',
      memberId,
      key: 'recipe-roti-telur-separuh-masak',
      name: 'Roti Bakar & Telur Separuh Masak',
      aliases: ['roti telur separuh masak', 'toast and half boiled eggs'],
      serving: '1 serving',
      kcal: 334,
      proteinG: 18.2,
      carbsG: 30.8,
      fatG: 14.6,
      kcalLow: 284,
      kcalHigh: 384,
      mine: true,
      note: 'Recipe: 3 ingredients, makes 1 serving. Estimated from ingredient macros.',
      ingredients: [
        { name: 'Roti Gardenia (2 slices)', qty: 2, unit: 'slice', n: 1, serving: '2 slices (60g)', servingG: 60, kcal: 150, proteinG: 5.2, carbsG: 28, fatG: 2 },
        { name: 'Telur ayam (2 eggs)', qty: 2, serving: '1 egg (50g)', servingG: 50, kcal: 144, proteinG: 12.6, carbsG: 0.8, fatG: 9.6 },
        { name: 'Kicap manis & mentega', qty: 1, serving: '1 tsp', servingG: 8, kcal: 40, proteinG: 0.4, carbsG: 2, fatG: 3 },
      ],
    },
  ];
}

const SAMPLE_SHOPPING = new Set(['Cili padi', 'Daun pandan']);

export interface SampleSummary {
  items: number;
  chores: number;
  purchases: number;
  shopping: number;
  ops: Op[];
}

/**
 * Delete ops for everything that came from the sample data: sample items
 * (matched by name + brand) with their history and purchases, sample chores
 * with their log, and the sample shopping entries. Members, locations and
 * anything you added yourself are kept.
 */
export function sampleDataOps(tables: Tables): SampleSummary {
  const itemKeys = new Set(SPECS.map(([name, brand]) => `${name}|${brand}`));
  const choreNames = new Set(CHORES.map(([name]) => name));
  const items = tables.items.filter((i) => itemKeys.has(`${i.name}|${i.brand ?? ''}`));
  const itemIds = new Set(items.map((i) => i.id));
  const chores = tables.chores.filter((c) => choreNames.has(c.name));
  const choreIds = new Set(chores.map((c) => c.id));
  const purchases = tables.purchases.filter((p) => p.itemId && itemIds.has(p.itemId));
  const shopping = tables.shopping.filter((s) => (s.itemId && itemIds.has(s.itemId)) || (!s.itemId && s.text && SAMPLE_SHOPPING.has(s.text)));

  const del = (table: Op['table'], id: string): Op => ({ t: 'delete', table, id });
  const ops: Op[] = [
    ...tables.events.filter((e) => itemIds.has(e.itemId)).map((e) => del('events', e.id)),
    ...purchases.map((p) => del('purchases', p.id)),
    ...shopping.map((s) => del('shopping', s.id)),
    ...items.map((i) => del('items', i.id)),
    ...tables.choreLog.filter((l) => choreIds.has(l.choreId)).map((l) => del('choreLog', l.id)),
    ...chores.map((c) => del('chores', c.id)),
  ];
  return { items: items.length, chores: chores.length, purchases: purchases.length, shopping: shopping.length, ops };
}

export function buildEmptyData(members: Member[]): Tables {
  return {
    ...emptyTables(),
    members,
    locations: buildLocations(),
    items: [],
    events: [],
    purchases: [],
    receipts: [],
    shopping: [],
    chores: [],
    choreLog: [],
  };
}
