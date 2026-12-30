import { CIQUAL_NAME_LANGS } from "@/config/catalog";
import { t } from "@/i18n";
import { LANGUAGES, type Language } from "@/i18n/languages";
import { db } from "@/lib/db";
import { ciqualNames } from "./catalog";

/**
 * Le journal et les plats gardent une copie du nom de l'aliment. Pour les aliments CIQUAL,
 * on la remet dans la langue de l'app. Seul un nom identique à un nom officiel (avec ou sans
 * « pesé cuit ») est remplacé : un nom différent n'est jamais touché. Les valeurs ne changent pas.
 */
type Names = Record<string, string>;
type Loader = (lang: string) => Promise<Names | null>;

const PREFIX = "ciqual:";
const cooked = (name: string, lang: Language) => t("cooked.entry-name", { name }, lang);
const key = (id: string, name: string) => `${id}|${name}`;

export async function renameCiqualFoods(lang: Language, load: Loader = ciqualNames): Promise<number> {
  const entries = await db.logEntries.where("refId").startsWith(PREFIX).toArray();
  const recipes = await db.recipes.toArray();
  const stored = [
    ...entries.map((e) => ({ id: e.refId, name: e.name })),
    ...recipes.flatMap((r) => r.ingredients.map((i) => ({ id: i.foodId, name: i.name }))),
  ];
  if (!stored.length) return 0;

  const current = await load(lang);
  if (!current) return 0;
  const stale = stored.filter((s): s is { id: string; name: string } => {
    const name = current[s.id.slice(PREFIX.length)];
    return !!name && s.id.startsWith(PREFIX) && !!s.name && s.name !== name && s.name !== cooked(name, lang);
  });
  if (!stale.length) return 0;

  // Les autres langues ne sont chargées que s'il reste quelque chose à traduire.
  const all = (await Promise.all(CIQUAL_NAME_LANGS.map(load))).filter((n): n is Names => !!n);
  const langs = Object.keys(LANGUAGES) as Language[];
  const renames = new Map<string, string>();
  for (const s of stale) {
    const code = s.id.slice(PREFIX.length);
    const known = all.map((n) => n[code]).filter(Boolean);
    if (known.includes(s.name)) renames.set(key(s.id, s.name), current[code]);
    else if (known.some((k) => langs.some((l) => cooked(k, l) === s.name))) renames.set(key(s.id, s.name), cooked(current[code], lang));
  }
  if (!renames.size) return 0;

  await db.transaction("rw", db.logEntries, db.recipes, async () => {
    await db.logEntries
      .where("refId")
      .startsWith(PREFIX)
      .modify((e) => {
        e.name = renames.get(key(e.refId, e.name)) ?? e.name;
      });
    await db.recipes.toCollection().modify((r) => {
      for (const i of r.ingredients) {
        if (i.name) i.name = renames.get(key(i.foodId, i.name)) ?? i.name;
      }
    });
  });
  return renames.size;
}
