"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { useBricks } from "@/bricks/use-bricks";
import { renameCiqualFoods } from "@/features/foods/rename";
import { needsOnboarding } from "@/features/profile/profile";
import { useT } from "@/i18n/use-t";

/** Au lancement : stockage persistant, service worker, et Première ouverture si l'app est vierge. */
export function AppBoot() {
  const router = useRouter();
  const pathname = usePathname();
  const on = useBricks();
  const onboarding = on("onboarding");
  const { lang } = useT();

  // Les noms d'aliments CIQUAL déjà enregistrés suivent la langue de l'app.
  useEffect(() => {
    renameCiqualFoods(lang).catch(() => {});
  }, [lang]);

  useEffect(() => {
    navigator.storage?.persist?.().catch(() => {});
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
  }, []);

  useEffect(() => {
    if (!onboarding || pathname?.startsWith("/bienvenue")) return;
    needsOnboarding().then((yes) => yes && router.replace("/bienvenue/"));
  }, [onboarding, pathname, router]);

  return null;
}
