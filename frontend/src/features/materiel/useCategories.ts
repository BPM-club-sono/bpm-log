import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { Categorie } from "@/lib/types";

/** Null tant qu'on ne sait pas : la liste attend, plutôt que de se ranger sous les yeux. */
export function useCategories(): Categorie[] | null {
  const [cats, setCats] = useState<Categorie[] | null>(null);
  useEffect(() => {
    let perime = false;
    void api<Categorie[]>("/categories")
      .catch(() => [])
      .then((c) => !perime && setCats(c));
    return () => {
      perime = true;
    };
  }, []);
  return cats;
}
