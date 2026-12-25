// The picture for an item when there is no photo: what the thing is, from its name (English and Malay),
// else its category. First match wins, so the more exact words come first.
import {
  Apple, Baby, Banana, Bandage, BatteryFull, Bean, Beef, Brush, Bubbles, CakeSlice, Candy, Carrot, Cat, Citrus, Coffee, Cookie, Croissant, CupSoda, Dog, Droplet, Drumstick, Egg, Fish, Flame,
  GlassWater, Hand, IceCreamCone, LeafyGreen, Lightbulb, Milk, Nut, Pill, Popcorn, Scissors, Scroll, Shirt, Shrimp, SoapDispenserDroplet, Soup, SprayCan, Sun, Trash2, Wheat, Wind,
  type LucideIcon,
} from 'lucide-react';

const WORDS: [RegExp, LucideIcon][] = [
  [/sunscreen|sunblock|\bspf|\buv\b/, Sun],
  [/tissue|tisu|toilet roll|kitchen towel|paper towel/, Scroll],
  [/garbage|trash|sampah|bin (bag|liner)/, Trash2],
  [/ice ?cream|ais ?krim/, IceCreamCone],
  [/egg|telur/, Egg],
  [/santan|coconut milk|milk|susu|yogh?urt|cheese|keju/, Milk],
  [/coffee|kopi|nescaf|\btea\b|\bteh\b|milo|cocoa|koko/, Coffee],
  [/mineral|drinking water|air (mineral|minuman)/, GlassWater],
  [/juice|jus|soda|cola|coke|cordial|sirap|minuman/, CupSoda],
  [/dishwash|detergent|sabun|soap|hand ?wash|body ?wash|shower|syampu|shampoo|conditioner|cleanser/, SoapDispenserDroplet],
  [/sponge|span\b|scrub|bleach|klorox|clorox/, Bubbles],
  [/spray|ridsect|insect|mosquito|nyamuk|air fresh/, SprayCan],
  [/softener|laundry|dobi/, Shirt],
  [/tooth ?brush|berus|brush/, Brush],
  [/razor|shaver|cukur|scissors/, Scissors],
  [/diaper|nappy|lampin|baby|bayi/, Baby],
  [/batter(y|ies)|bateri/, BatteryFull],
  [/bulb|mentol|lampu/, Lightbulb],
  [/plaster|bandage|first aid/, Bandage],
  [/panadol|paracetamol|vitamin|supplement|ubat|medicine|pill/, Pill],
  [/glove|sarung tangan|sanitizer|sanitiser/, Hand],
  [/perfume|deodorant|minyak wangi|fragrance/, Wind],
  [/oil|minyak|serum|toner|lotion|micellar|mouthwash|kicap|sauce|sos\b|vinegar|cuka|honey|madu/, Droplet],
  [/prawn|shrimp|udang/, Shrimp],
  [/fish|ikan|sardin|tuna|salmon|bilis/, Fish],
  [/chicken|ayam|nugget|turkey/, Drumstick],
  [/beef|daging|lamb|kambing|mutton|sausage|sosej|burger/, Beef],
  [/noodle|mee\b|mi\b|maggi|bihun|kuey|pasta|spaghetti|soup|sup\b|kari|curry/, Soup],
  [/bread|roti|bun\b|loaf|croissant/, Croissant],
  [/rice|beras|flour|tepung|oat|cereal|bijirin|gandum/, Wheat],
  [/cake|kek\b/, CakeSlice],
  [/biscuit|biskut|cookie|cracker/, Cookie],
  [/chips|kerepek|keropok|popcorn|snack/, Popcorn],
  [/chocolate|coklat|candy|gula-gula|sugar|gula/, Candy],
  [/peanut|kacang|almond|cashew|nut\b/, Nut],
  [/bean|tauhu|tofu|tempe|lentil|dal\b/, Bean],
  [/chil[li]+|cili|sambal|pepper|lada|spice|rempah/, Flame],
  [/banana|pisang/, Banana],
  [/lemon|limau|orange|oren|lime/, Citrus],
  [/carrot|lobak|potato|kentang|onion|bawang|garlic|ginger|halia|shallot/, Carrot],
  [/vegetable|sayur|spinach|bayam|kangkung|lettuce|cabbage|kobis|sawi|salad/, LeafyGreen],
  [/apple|epal|fruit|buah|mango|grape|anggur|tomato/, Apple],
  [/cat food|kucing|kibble/, Cat],
  [/dog food|anjing/, Dog],
];

export function itemIcon(name: string, fallback: LucideIcon): LucideIcon {
  const n = name.toLowerCase();
  return WORDS.find(([re]) => re.test(n))?.[1] ?? fallback;
}
