import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import en from "../../../public/data/ciqual-names.en.json";
import fr from "../../../public/data/ciqual-names.fr.json";
import { renameCiqualFoods } from "./rename";

const load = async (lang: string) => (lang === "fr" ? fr : en) as Record<string, string>;
const code = "6254";
const enName = en[code];
const frName = fr[code];
const snapshot = { kcal: 100, protein: 10, carbs: 0, fat: 5, fiber: 0 };
const entry = (id: string, name: string, refId = `ciqual:${code}`) => ({
  id, name, refId, date: "2026-12-30", time: "12:00", meal: "lunch" as const, refType: "food" as const, grams: 100, snapshot, updatedAt: 1,
});

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
});

describe("noms CIQUAL enregistrés", () => {
  it("traduit le journal, les pesées cuites et les ingrédients de plat", async () => {
    await db.logEntries.bulkAdd([entry("a", enName), entry("b", `${enName}, pesé cuit`), entry("c", "Mon steak"), entry("d", enName, "perso-1")]);
    await db.recipes.add({ id: "r", name: "Bolo", kind: "recipe", servings: 1, updatedAt: 1, ingredients: [{ foodId: `ciqual:${code}`, grams: 100, name: enName }] });

    await renameCiqualFoods("fr", load);

    const names = (await db.logEntries.orderBy("id").toArray()).map((e) => e.name);
    expect(names).toEqual([frName, `${frName}, pesé cuit`, "Mon steak", enName]);
    expect((await db.recipes.get("r"))!.ingredients[0].name).toBe(frName);
    expect((await db.logEntries.get("a"))!.updatedAt).toBe(1);
  });

  it("revient à l'anglais quand on change de langue, puis ne fait plus rien", async () => {
    await db.logEntries.add(entry("a", frName));
    expect(await renameCiqualFoods("en", load)).toBe(1);
    expect((await db.logEntries.get("a"))!.name).toBe(enName);
    expect(await renameCiqualFoods("en", load)).toBe(0);
  });
});
