import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { db } from "@/lib/db";
import type { Prestation } from "@/lib/types";
import { aPointer } from "@/features/prestations/aPointer";
import { RaccourcisPointage } from "@/features/prestations/RaccourcisPointage";

/** Sous le scanner : charger ou décharger une prestation se fait code après code,
 *  on vient donc naturellement ici. Hors ligne, on propose celles déjà ouvertes. */
export function PointerPrestation() {
  const [prestations, setPrestations] = useState<Prestation[]>([]);

  useEffect(() => {
    let active = true;
    async function load() {
      let liste: Prestation[];
      try {
        liste = await api<Prestation[]>("/prestations");
      } catch {
        liste = (await db.presta_snapshots.toArray()).map((s) => s.presta);
      }
      if (active) setPrestations(aPointer(liste));
    }
    void load().catch(() => {
      // Raccourci facultatif : sans données, le scanner reste utilisable.
    });
    return () => {
      active = false;
    };
  }, []);

  if (prestations.length === 0) return null;
  return (
    <section className="space-y-3">
      <h2 className="titre-section">Pointer une prestation</h2>
      {prestations.map((p) => (
        <div key={p.id} className="space-y-3 rounded-2xl bg-surface p-4 shadow-card">
          <p className="truncate font-semibold">{p.nom}</p>
          <RaccourcisPointage presta={p} />
        </div>
      ))}
    </section>
  );
}
