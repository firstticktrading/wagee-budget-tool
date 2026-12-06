import "dotenv/config";
import { sql } from "drizzle-orm";
import { getDb, type Db } from "./index";
import * as t from "./schema";
import { addDays, localDateString, zonedWallTimeToUtc } from "../domain/lead-time";

/**
 * Seeds Mad Shak's real catering menu, taken from the 2025 printed menu.
 *
 * Everything here is a starting point the owner edits in the admin, not a
 * fixture the code depends on. Where the menu does not say how many people a
 * tray feeds, `serves` is left null rather than guessed: an invented number
 * would silently mis-count kitchen capacity.
 */

const DAYS_OF_SLOTS = 60;

type ChoiceSeed = { group: string; choices: string[] };
type PackageSeed = {
  name: string;
  description?: string;
  category: string;
  mode: "per_head" | "platter" | "per_kg";
  priceCents: number;
  serves: number | null;
  leadTimeDays: number;
  minQuantity: number;
  choices?: ChoiceSeed;
};

const SANDWICH_FILLINGS = [
  "Chicken Schnitz",
  "Tandoori Chicken",
  "Momi's Roast Beef",
  "Ham & Salad",
  "Salami & Salad",
  "Gourmet Tuna",
  "Egg & Salad",
  "Euro Veg",
  "Falafel",
  "Assorted",
];

const PACKAGES: PackageSeed[] = [
  // --- Breakfast. Menu states a minimum of 6 per item. ---
  { name: "EBC Slider", category: "Breakfast", mode: "per_head", priceCents: 600, serves: 1, leadTimeDays: 1, minQuantity: 6 },
  { name: "Halloumi & Egg Slider", category: "Breakfast", mode: "per_head", priceCents: 750, serves: 1, leadTimeDays: 1, minQuantity: 6 },
  {
    name: "Bourek Fingers",
    description: "Filo pastry, cut into 3.",
    category: "Breakfast",
    mode: "per_head", priceCents: 500, serves: 1, leadTimeDays: 1, minQuantity: 6,
    choices: { group: "Filling", choices: ["Spinach & Cheese", "Beef & Onion"] },
  },
  {
    name: "Breakfast Cups",
    category: "Breakfast",
    mode: "per_head", priceCents: 600, serves: 1, leadTimeDays: 1, minQuantity: 6,
    choices: { group: "Choice", choices: ["Fruit & Granola Yoghurt", "Seasonal Fruit Cup"] },
  },

  // --- Sandwiches and wraps. Generously filled and cut to share. ---
  {
    name: "Sandwich",
    description: "Generously filled and cut to share. Choose your own or go assorted.",
    category: "Sandwiches & Wraps",
    mode: "per_head", priceCents: 950, serves: 1, leadTimeDays: 1, minQuantity: 1,
    choices: { group: "Filling", choices: SANDWICH_FILLINGS },
  },
  {
    name: "Wrap",
    description: "Generously filled and cut to share. Choose your own or go assorted.",
    category: "Sandwiches & Wraps",
    mode: "per_head", priceCents: 1250, serves: 1, leadTimeDays: 1, minQuantity: 1,
    choices: { group: "Filling", choices: SANDWICH_FILLINGS },
  },

  // --- Hot platters. Menu states a minimum of 6 per item. ---
  {
    name: "Chicken Slider",
    category: "Hot Platters",
    mode: "per_head", priceCents: 700, serves: 1, leadTimeDays: 1, minQuantity: 6,
    choices: {
      group: "Style",
      choices: ["Mad Chicken", "Buffalo Chicken"],
    },
  },
  {
    name: "Angus Slider",
    category: "Hot Platters",
    mode: "per_head", priceCents: 700, serves: 1, leadTimeDays: 1, minQuantity: 6,
    choices: { group: "Style", choices: ["Simple Angus", "OZ Angus"] },
  },

  // --- Hot Feast Builder. Each component is priced on its own, so each is a
  //     Package; the builder is a way of presenting them, not a separate thing.
  {
    name: "Momi's Roast Beef",
    description: "24 hour slow cooked pulled roast beef with homemade gravy.",
    category: "Hot Feast — Protein",
    mode: "per_kg", priceCents: 5000, serves: 6, leadTimeDays: 2, minQuantity: 1,
  },
  {
    name: "Chicken Skewers",
    description: "Flame grilled chicken skewers.",
    category: "Hot Feast — Protein",
    mode: "per_kg", priceCents: 4000, serves: 6, leadTimeDays: 1, minQuantity: 1,
    choices: { group: "Marinade", choices: ["Satay", "Tandoori", "Lemon Pepper"] },
  },
  { name: "Creamy Beef Lasagna (Small)", description: "Homemade. Serves 6 to 8.", category: "Hot Feast — Protein", mode: "platter", priceCents: 10_000, serves: 7, leadTimeDays: 2, minQuantity: 1 },
  { name: "Creamy Beef Lasagna (Large)", description: "Homemade. Serves 12 to 14.", category: "Hot Feast — Protein", mode: "platter", priceCents: 18_000, serves: 13, leadTimeDays: 2, minQuantity: 1 },

  { name: "Middle Eastern Rice", description: "Traditional rice cooked with middle eastern spices, topped with nuts.", category: "Hot Feast — Sides", mode: "platter", priceCents: 4_000, serves: null, leadTimeDays: 1, minQuantity: 1 },
  { name: "Scalloped Potato", description: "Thin potato layers baked in cream cheese and cheddar, oven-finished until golden.", category: "Hot Feast — Sides", mode: "platter", priceCents: 6_000, serves: null, leadTimeDays: 1, minQuantity: 1 },

  { name: "Chickpea Quinoa Salad", description: "Chickpeas, quinoa, tomato, roasted red capsicum and kale in a lemon and olive oil dressing.", category: "Hot Feast — Salads", mode: "platter", priceCents: 4_000, serves: null, leadTimeDays: 1, minQuantity: 1 },
  { name: "Greek Salad", description: "Lettuce, tomato, cucumber, red onion, olives and feta with olive oil and oregano.", category: "Hot Feast — Salads", mode: "platter", priceCents: 4_000, serves: null, leadTimeDays: 1, minQuantity: 1 },
  { name: "Creamy Coleslaw", description: "Red and white cabbage, carrot, pickles and dill in a smooth mayo dressing.", category: "Hot Feast — Salads", mode: "platter", priceCents: 4_000, serves: null, leadTimeDays: 1, minQuantity: 1 },

  // --- Mad Boxes ---
  { name: "Savoury Munch Box (Small)", description: "A mixed box of finger food. No two boxes are the same.", category: "Mad Boxes", mode: "platter", priceCents: 6_000, serves: null, leadTimeDays: 1, minQuantity: 1 },
  { name: "Savoury Munch Box (Large)", description: "A mixed box of finger food. No two boxes are the same.", category: "Mad Boxes", mode: "platter", priceCents: 10_000, serves: null, leadTimeDays: 1, minQuantity: 1 },
  { name: "Dessert Delights (Small)", description: "Muffins, croissants, danishes, banana bread and assorted slices.", category: "Mad Boxes", mode: "platter", priceCents: 4_000, serves: null, leadTimeDays: 1, minQuantity: 1 },
  { name: "Dessert Delights (Large)", description: "Muffins, croissants, danishes, banana bread and assorted slices.", category: "Mad Boxes", mode: "platter", priceCents: 6_500, serves: null, leadTimeDays: 1, minQuantity: 1 },
  { name: "Seasonal Fruit Platter (Small)", description: "Seasonal fruits, sliced and ready to serve.", category: "Mad Boxes", mode: "platter", priceCents: 5_000, serves: null, leadTimeDays: 1, minQuantity: 1 },
  { name: "Seasonal Fruit Platter (Large)", description: "Seasonal fruits, sliced and ready to serve.", category: "Mad Boxes", mode: "platter", priceCents: 7_000, serves: null, leadTimeDays: 1, minQuantity: 1 },
];

/** Starting capacity: four orders an hour, which is what the kitchen says it can do. */
const SLOT_TEMPLATES = [
  { startTime: "09:00:00", endTime: "10:00:00", capacityServes: 120, maxOrders: 4 },
  { startTime: "11:00:00", endTime: "12:00:00", capacityServes: 120, maxOrders: 4 },
  { startTime: "12:00:00", endTime: "13:00:00", capacityServes: 120, maxOrders: 4 },
];
const WEEKDAYS = [1, 2, 3, 4, 5];
const CUTOFF_HOURS_BEFORE = 18;

/**
 * Wipes every cafe and writes Mad Shak's afresh. Destructive: the deploy step
 * calls it only when the database holds no cafe yet.
 */
export async function seed(db: Db = getDb()) {

  // Everything hangs off cafes, so this clears the lot.
  await db.execute(sql`truncate table ${t.cafes} cascade`);

  const [cafe] = await db
    .insert(t.cafes)
    .values({
      name: "Mad Shak's",
      slug: "mad-shaks",
      timezone: "Australia/Melbourne",
      email: "madshakscafe@gmail.com",
      phone: "(03) 9768 2983",
      addressLine1: "56 Letcon Drive",
      suburb: "Bangholme",
      state: "VIC",
      postcode: "3175",
      deliveryEnabled: true,
      deliveryFreeOverCents: 20_000,
      deliveryFeeCents: 1_500,
      deliverySuburbs: [
        "Bangholme", "Dandenong South", "Keysborough", "Lyndhurst", "Carrum Downs",
      ],
      quoteValidDays: 14,
    })
    .returning();

  await db.insert(t.staffUsers).values({
    cafeId: cafe.id,
    name: "Owner",
    email: "madshakscafe@gmail.com",
    role: "owner",
  });

  for (const [index, seed] of PACKAGES.entries()) {
    const [pkg] = await db
      .insert(t.packages)
      .values({
        cafeId: cafe.id,
        name: seed.name,
        description: seed.description ?? null,
        category: seed.category,
        mode: seed.mode,
        priceCents: seed.priceCents,
        serves: seed.serves,
        leadTimeDays: seed.leadTimeDays,
        minQuantity: seed.minQuantity,
        sortOrder: index,
      })
      .returning();

    if (seed.choices) {
      await db.insert(t.packageChoices).values(
        seed.choices.choices.map((name, i) => ({
          cafeId: cafe.id,
          packageId: pkg.id,
          groupName: seed.choices!.group,
          name,
          sortOrder: i,
        })),
      );
    }
  }

  await db.insert(t.slotTemplates).values(
    WEEKDAYS.flatMap((weekday) =>
      SLOT_TEMPLATES.map((s) => ({
        cafeId: cafe.id,
        weekday,
        startTime: s.startTime,
        endTime: s.endTime,
        capacityServes: s.capacityServes,
        maxOrders: s.maxOrders,
        cutoffHoursBefore: CUTOFF_HOURS_BEFORE,
      })),
    ),
  );

  const today = localDateString(new Date(), cafe.timezone);
  const slotRows = [];
  for (let offset = 0; offset < DAYS_OF_SLOTS; offset++) {
    const serviceDate = addDays(today, offset);
    const [y, m, d] = serviceDate.split("-").map(Number);
    const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    if (!WEEKDAYS.includes(weekday)) continue;

    for (const s of SLOT_TEMPLATES) {
      const startsAt = zonedWallTimeToUtc(serviceDate, s.startTime, cafe.timezone);
      const cutoffAt = new Date(
        startsAt.getTime() - CUTOFF_HOURS_BEFORE * 3_600_000,
      );
      slotRows.push({
        cafeId: cafe.id,
        serviceDate,
        startTime: s.startTime,
        endTime: s.endTime,
        capacityServes: s.capacityServes,
        maxOrders: s.maxOrders,
        cutoffAt,
      });
    }
  }
  await db.insert(t.slots).values(slotRows);

  console.log(`Seeded ${cafe.name}`);
  console.log(`  ${PACKAGES.length} packages`);
  console.log(`  ${slotRows.length} slots over ${DAYS_OF_SLOTS} days`);
}

// Run as `npm run db:seed`, not when imported by the deploy step.
if (process.argv[1]?.replace(/\\/g, "/").endsWith("src/db/seed.ts")) {
  seed()
    .then(() => process.exit(0))
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}
