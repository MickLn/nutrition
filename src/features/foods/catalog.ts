import MiniSearch from "minisearch";
import { CIQUAL_NAME_LANGS } from "@/config/catalog";
import { FOOD } from "@/config/food";
import { db, type Food } from "@/lib/db";
import type { FoodItem } from "./types";

/**
 * Catalogue d'aliments : table CIQUAL (fichiers dans public/data, hors ligne) + aliments perso (base locale).
 * Les noms CIQUAL viennent d'un fichier par langue ; s'il manque, on prend l'anglais.
 */
type CiqualFile = { fields: string[]; foods: Record<string, number[]> };

const FALLBACK_LANG = "en";
const cache = new Map<string, Promise<FoodItem[]>>();

/** Minuscules, sans accents ni lettres liées : « pate » trouve « pâtes », « œuf » trouve « Oeuf ». */
export const normalize = (s: string) =>
  s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/œ/g, "oe").replace(/æ/g, "ae");

async function getJSON<T>(url: string): Promise<T | null> {
  const res = await fetch(url);
  return res.ok ? ((await res.json()) as T) : null;
}

/** Noms CIQUAL par code, dans la langue demandée (anglais si la langue n'a pas de fichier). */
export const ciqualNames = (lang: string) =>
  getJSON<Record<string, string>>(`/data/ciqual-names.${CIQUAL_NAME_LANGS.includes(lang) ? lang : FALLBACK_LANG}.json`);

export function ciqualFoods(lang: string): Promise<FoodItem[]> {
  if (!cache.has(lang)) {
    const p = (async () => {
      const [data, names] = await Promise.all([
        getJSON<CiqualFile>("/data/ciqual.json"),
        ciqualNames(lang),
      ]);
      if (!data || !names) throw new Error("ciqual-missing");
      const at = (k: string) => data.fields.indexOf(k);
      return Object.entries(data.foods).map(([code, v]) => ({
        id: `ciqual:${code}`,
        name: names[code] ?? code,
        per100g: { kcal: v[at("kcal")], protein: v[at("protein")], carbs: v[at("carbs")], fat: v[at("fat")], fiber: v[at("fiber")] },
        portions: [],
      }));
    })();
    p.catch(() => cache.delete(lang));
    cache.set(lang, p);
  }
  return cache.get(lang)!;
}

export function fromCustom(f: Food): FoodItem {
  return { id: f.id, name: f.brand ? `${f.name} ${f.brand}` : f.name, per100g: { ...f.per100g, fiber: f.per100g.fiber ?? 0 }, portions: f.portions };
}

/** Index de recherche : tolère une faute de frappe et les débuts de mots. Les aliments perso passent devant à score égal. */
export function buildIndex(items: FoodItem[]) {
  const index = new MiniSearch<FoodItem>({
    fields: ["name"],
    storeFields: ["id"],
    processTerm: (term) => normalize(term),
    searchOptions: { prefix: true, fuzzy: 0.2, combineWith: "AND" },
  });
  index.addAll(items);
  const byId = new Map(items.map((i) => [i.id, i]));
  return (query: string, limit: number): FoodItem[] => {
    // « lait » doit montrer les laits avant les yaourts « au lait » : le nom qui commence par le mot cherché passe devant.
    const first = normalize(query).trim().split(/[^\p{L}\p{N}]+/u)[0];
    const startsWith = (id: string) => !!first && normalize(byId.get(id)!.name).startsWith(first);
    return index
      .search(query, { boostDocument: (id) => (String(id).startsWith("ciqual:") ? 1 : 1.5) * (startsWith(String(id)) ? FOOD.headWordBoost : 1) })
      .slice(0, limit)
      .map((r) => byId.get(String(r.id))!);
  };
}

export async function loadSearch(lang: string) {
  const [ciqual, custom] = await Promise.all([ciqualFoods(lang), db.foods.toArray()]);
  return buildIndex([...custom.map(fromCustom), ...ciqual]);
}
