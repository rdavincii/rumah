// Stock drawn as the thing itself: 11 dots wide, 14 high, filled from the floor up.
// The name picks the shape; the person can pick another one (item.shape).
import type { Cell } from './dots';
import type { Item } from './types';

export const SHAPE_COLS = 11;
export const SHAPE_ROWS = 14;

const rep = (row: string, n: number) => Array.from({ length: n }, () => row);
const FULL = '###########';
const WIDE = '.#########.';
const MID = '..#######..';
const SLIM = '...#####...';
const THIN = '....###....';
const NONE = '...........';

const ART = {
  sack: { label: 'Sack', art: [MID, SLIM, MID, WIDE, ...rep(FULL, 9), WIDE] },
  bottle: { label: 'Bottle', art: [...rep(THIN, 3), SLIM, MID, ...rep(WIDE, 8), MID] },
  milk: { label: 'Carton', art: [SLIM, THIN, SLIM, MID, ...rep(WIDE, 10)] },
  can: { label: 'Can', art: [NONE, WIDE, NONE, ...rep(WIDE, 9), NONE, WIDE] },
  jar: { label: 'Jar', art: [NONE, MID, MID, NONE, MID, ...rep(WIDE, 8), MID] },
  tub: { label: 'Tub', art: [...rep(NONE, 3), FULL, FULL, NONE, ...rep(WIDE, 5), ...rep(MID, 3)] },
  tube: { label: 'Tube', art: [FULL, FULL, ...rep(WIDE, 3), ...rep(MID, 3), SLIM, SLIM, NONE, ...rep(SLIM, 3)] },
  pump: { label: 'Pump bottle', art: ['..#####....', '..#..##....', '.....##....', '....####...', MID, ...rep(WIDE, 9)] },
  spray: { label: 'Spray', art: ['.#######...', '.########..', '.....####..', '....###..#.', '....###....', SLIM, MID, ...rep(WIDE, 6), MID] },
  detergent: { label: 'Detergent', art: ['...###.....', '...###.....', '..#####....', WIDE, ...rep('.#####..##.', 3), ...rep(WIDE, 7)] },
  dropper: { label: 'Serum', art: [...rep(THIN, 3), NONE, SLIM, SLIM, MID, ...rep(WIDE, 6), MID] },
  soap: { label: 'Soap', art: ['..#........', '.......##..', '.......##..', '...#.......', NONE, NONE, MID, WIDE, ...rep(FULL, 4), WIDE, MID] },
  roll: { label: 'Tissue roll', art: [MID, '####...####', '###.....###', '####...####', '##.#####.##', '###.....###', ...rep(FULL, 7), WIDE] },
  toothbrush: { label: 'Toothbrush', art: ['.....###...', ...rep('..######...', 5), '.....###...', '.....##....', '.....##....', ...rep('.....###...', 4), '......#....'] },
  binbag: { label: 'Bin bag', art: ['....#.#....', '.....#.....', THIN, MID, WIDE, ...rep(FULL, 8), WIDE] },
  egg: { label: 'Egg', art: [THIN, SLIM, MID, MID, WIDE, WIDE, ...rep(FULL, 5), WIDE, MID, SLIM] },
  bread: { label: 'Bread', art: [NONE, MID, WIDE, ...rep(FULL, 3), ...rep(WIDE, 8)] },
  bowl: { label: 'Bowl', art: [NONE, '...#...#...', '..#...#....', '...#...#...', NONE, FULL, FULL, WIDE, WIDE, MID, MID, SLIM, THIN, SLIM] },
  cup: { label: 'Mug', art: [NONE, '..#..#.....', '...#..#....', '..#..#.....', NONE, '########...', '##########.', '########..#', '########..#', '########..#', '##########.', '########...', '########...', '.######....'] },
  packet: { label: 'Packet', art: ['#.#.#.#.#.#', FULL, ...rep(WIDE, 10), FULL, '#.#.#.#.#.#'] },
  cookie: { label: 'Biscuit', art: [...rep(NONE, 3), SLIM, MID, '.###.#####.', '########.##', FULL, '##.########', '######.####', '########.##', '.##.######.', MID, SLIM] },
  cake: { label: 'Cake', art: ['.....#.....', '.....#.....', '.....#.....', NONE, MID, WIDE, FULL, NONE, FULL, FULL, NONE, FULL, FULL, FULL] },
  cone: { label: 'Ice cream', art: [THIN, MID, WIDE, WIDE, WIDE, FULL, NONE, WIDE, WIDE, MID, MID, SLIM, THIN, '.....#.....'] },
  cheese: { label: 'Cheese', art: [...rep(NONE, 4), '.......##..', '.....#####.', '...########', '.##########', NONE, FULL, '##.########', '########.##', FULL, FULL] },
  drumstick: { label: 'Chicken', art: ['...####....', '..######...', '.########..', '.########..', WIDE, WIDE, '..########.', MID, SLIM, '.....###...', '.....###...', '......##...', '.....####..', '.....#..#..'] },
  meat: { label: 'Meat', art: [...rep(NONE, 3), '..#####....', '.########..', '##########.', '###...#####', '##..#..####', '##..#..####', '###...#####', '.##########', WIDE, MID, '...####....'] },
  fish: { label: 'Fish', art: [...rep(NONE, 4), '...####...#', '..######.##', '.##.#######', FULL, FULL, '.##########', '..######.##', '...####...#', NONE, NONE] },
  apple: { label: 'Apple', art: ['......##...', '.....##....', '.....#.....', '..###.###..', WIDE, ...rep(FULL, 5), WIDE, WIDE, MID, '...##.##...'] },
  banana: { label: 'Banana', art: [NONE, '.........#.', '........##.', '........##.', '.......###.', '.......####', '......#####', '......#####', '.....#####.', '....######.', '...######..', '########...', '#######....', '.####......'] },
  orange: { label: 'Orange', art: ['......##...', '.....###...', '.....#.....', SLIM, MID, WIDE, ...rep(FULL, 5), WIDE, MID, SLIM] },
  carrot: { label: 'Carrot', art: ['.#...#...#.', '..#..#..#..', '...#.#.#...', THIN, MID, MID, MID, SLIM, SLIM, SLIM, THIN, THIN, THIN, '.....#.....'] },
  leaf: { label: 'Greens', art: [THIN, SLIM, '..###.###..', '.####.####.', '.####.####.', ...rep('#####.#####', 3), '.####.####.', '..###.###..', '...##.##...', ...rep('.....#.....', 3)] },
  onion: { label: 'Onion', art: ['.....#.....', '.....#.....', THIN, THIN, SLIM, MID, '.####.####.', ...rep('####.#.####', 4), '.####.####.', MID, SLIM] },
  chili: { label: 'Chili', art: ['.......##..', '......##...', '.....###...', ...rep('....#####..', 4), '...#####...', '...#####...', '...####....', '..####.....', '..###......', '.###.......', '.#.........'] },
  pill: { label: 'Medicine', art: [SLIM, ...rep(MID, 5), NONE, ...rep(MID, 6), SLIM] },
  battery: { label: 'Battery', art: [THIN, THIN, WIDE, WIDE, '.####.####.', '.###...###.', '.####.####.', ...rep(WIDE, 7)] },
  bulb: { label: 'Light bulb', art: [SLIM, MID, WIDE, ...rep(FULL, 3), WIDE, MID, SLIM, SLIM, NONE, SLIM, SLIM, THIN] },
  paw: { label: 'Pet', art: [...rep(NONE, 3), '...##.##...', '...##.##...', '##.##.##.##', '##.......##', '##..###..##', SLIM, MID, WIDE, WIDE, WIDE, '..###.###..'] },
  box: { label: 'Box', art: [NONE, FULL, FULL, '####...####', '####...####', ...rep(FULL, 9)] },
} satisfies Record<string, { label: string; art: string[] }>;

export type ShapeName = keyof typeof ART;
export const SHAPES = Object.keys(ART) as ShapeName[];
export const isShape = (s: unknown): s is ShapeName => typeof s === 'string' && Object.hasOwn(ART, s);
export const shapeLabel = (s: ShapeName) => ART[s].label;
export const shapeArt = (s: ShapeName): readonly string[] => ART[s].art;

const cellCache = new Map<ShapeName, readonly Cell[]>();

/** The dots of a shape in the order they fill: from the floor up, left to right. */
export function shapeCells(s: ShapeName): readonly Cell[] {
  let cells = cellCache.get(s);
  if (!cells) {
    const out: Cell[] = [];
    for (let y = SHAPE_ROWS - 1; y >= 0; y--) for (let x = 0; x < SHAPE_COLS; x++) if (ART[s].art[y]![x] === '#') out.push([x, y]);
    cellCache.set(s, (cells = out));
  }
  return cells;
}

/** English and Malay words, first match wins: what a thing is packed in comes before what it is made of. */
const WORDS: [RegExp, ShapeName][] = [
  [/\b(cat|dog|kucing|anjing|pet)\b|whiskas|friskies|pedigree|royal canin|kibble|litter/i, 'paw'],
  [/batter(y|ies)|bateri/i, 'battery'],
  [/\b(bulb|mentol|lampu|led)\b/i, 'bulb'],
  [/tooth ?brush|berus gigi/i, 'toothbrush'],
  [/tooth ?paste|ubat gigi|colgate|darlie|sensodyne|sunscreen|\bspf\b|hand cream|lip balm|ointment/i, 'tube'],
  [/panadol|vitamin|supplement|\bpill|tablets?\b|capsule|ubat|medicine|paracetamol|fish oil|collagen/i, 'pill'],
  [/serum|essence|ampoule|\btoner\b|essential oil|eye drop/i, 'dropper'],
  [/tissue|tisu|toilet (paper|roll)|kitchen (towel|roll)|\broll\b|wipes|napkin/i, 'roll'],
  [/(garbage|trash|rubbish|bin|plastic) ?(bag|liner)s?|beg (sampah|plastik)/i, 'binbag'],
  [/peanut butter/i, 'jar'],
  [/(hand|liquid) ?soap|dish ?(wash|soap)/i, 'pump'],
  [/sheet mask|face mask|\bmasks?\b/i, 'packet'],
  [/deodorant|roll-?on|perfume|minyak wangi|fragrance/i, 'dropper'],
  [/spray|freshener|febreze|ridsect|shieldtox|glass cleaner|windex|disinfectant|dettol/i, 'spray'],
  [/detergent|softener|laundry|sabun basuh|downy|dynamo|\bbreeze\b|bleach|clorox|klorox|cleaner|fabric/i, 'detergent'],
  [/\bsoap\b|sabun (mandi|buku)|\bsponge|span\b/i, 'soap'],
  [/shampoo|syampu|conditioner|perapi|body ?wash|shower|hand ?(wash|soap)|dish|pinggan|sunlight|lotion|cleanser|moistur|micellar|face wash|mouthwash|\bgel\b/i, 'pump'],
  [/ice ?cream|aiskrim|gelato|popsicle|cornetto/i, 'cone'],
  [/noodle|\bmee\b|\bmi\b|maggi|ramen|laksa|kuey ?teow|bihun|vermicelli|pasta|spaghetti|macaroni|soup|\bsup\b/i, 'bowl'],
  [/\beggs?\b|telur/i, 'egg'],
  [/coffee|kopi|nescafe|\bteh?\b|\btea\b|milo|cocoa|koko|horlicks|matcha/i, 'cup'],
  [/yog(h)?urt|margarine|majerin|\bbutter\b|mentega|planta|ice cubes|cream cheese/i, 'tub'],
  [/\bcheese|keju|mozzarella|cheddar/i, 'cheese'],
  [/sardin|tuna|baked beans|\btin(ned)?\b|canned|\bcan\b|\bsoda\b|coke|coca ?cola|pepsi|100 ?plus|condensed|evaporated|luncheon/i, 'can'],
  [/milk|\bsusu\b|santan|juice|\bjus\b|oat drink|soya|dutch lady|farm fresh/i, 'milk'],
  [/\bjam\b|kaya|honey|madu|mayo|nutella|sambal|paste|pickle|jeruk|belacan|spread|marmite/i, 'jar'],
  [/\boil\b|minyak|kicap|sauce|\bsos\b|vinegar|cuka|cordial|syrup|sirap|water|\bair\b|ketchup|dressing|\bwine\b/i, 'bottle'],
  [/\brice\b|beras|flour|tepung|sugar|\bgula\b|\bsalt\b|garam|oats?\b|barley|lentil|dhal|kacang (hijau|merah)/i, 'sack'],
  [/chips|crisps|keropok|kerepek|snack|twisties|mamee|popcorn|nuts?\b|kacang|sweets|gula-gula|candy|chocolate|coklat|curry powder|serbuk|spice|rempah|frozen/i, 'packet'],
  [/biscuit|biskut|cookie|cracker|oreo|wafer/i, 'cookie'],
  [/\bcake|\bkek\b|kuih|pastry|donut|muffin/i, 'cake'],
  [/bread|\broti\b|gardenia|massimo|\bbun\b|toast|\bwrap|tortilla/i, 'bread'],
  [/chicken|ayam|nugget|\bturkey|\bduck|itik/i, 'drumstick'],
  [/beef|daging|lamb|mutton|kambing|\bmeat|steak|sausage|sosej|burger|bacon|\bham\b/i, 'meat'],
  [/\bfish|\bikan\b|salmon|prawn|udang|squid|sotong|crab|ketam|seafood|bilis|mackerel|kembung/i, 'fish'],
  [/banana|pisang/i, 'banana'],
  [/orange|\boren|limau|lemon|\blime\b|mandarin|grapefruit|citrus/i, 'orange'],
  [/apple|\bepal\b|\bpear|peach|mango|mangga|tomato|berry|berries|grape|anggur|papaya|betik|fruit|buah/i, 'apple'],
  [/carrot|lobak|radish|parsnip/i, 'carrot'],
  [/onion|bawang|garlic|shallot|potato|kentang|ginger|halia/i, 'onion'],
  [/chil(l)?i|cili|\blada\b|capsicum|\bpepper\b/i, 'chili'],
  [/vegetable|sayur|spinach|bayam|kangkung|lettuce|salad|cabbage|kubis|broccoli|sawi|herb|\bdaun\b|celery|cucumber|timun|leek/i, 'leaf'],
];

const BY_UNIT: [RegExp, ShapeName][] = [
  [/bottle|botol/i, 'bottle'],
  [/\b(can|tin)s?\b/i, 'can'],
  [/jar|balang/i, 'jar'],
  [/tube|tiub/i, 'tube'],
  [/tub\b/i, 'tub'],
  [/carton|kotak/i, 'milk'],
  [/roll/i, 'roll'],
  [/loaf|slice/i, 'bread'],
  [/bag|\bkg\b|sack/i, 'sack'],
  [/pack|packet|pek|sachet/i, 'packet'],
];

const BY_CATEGORY: Record<string, ShapeName> = {
  pantry: 'jar', fresh: 'leaf', frozen: 'packet', beverages: 'bottle', snacks: 'packet', cleaning: 'spray',
  laundry: 'detergent', bath: 'pump', skincare: 'dropper', household: 'box', other: 'box',
};

/** The shape its name asks for, then its unit, then its kind of thing. */
export function guessShape(item: Pick<Item, 'name' | 'unit' | 'category'>): ShapeName {
  const name = item.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const hit = WORDS.find(([re]) => re.test(name)) ?? BY_UNIT.find(([re]) => re.test(item.unit ?? ''));
  return hit?.[1] ?? BY_CATEGORY[item.category] ?? 'box';
}

export const shapeOf = (item: Pick<Item, 'name' | 'unit' | 'category' | 'shape'>): ShapeName => (isShape(item.shape) ? item.shape : guessShape(item));
