import { useEffect, useState } from "react";
import { useAuth } from "@/app/AuthContext";
import { ajouter, deltaEnAttente, texteEcart } from "@/lib/quantite";
import { syncEngine } from "@/lib/syncEngine";
import type { Mouvement, QuantiteDetail } from "@/lib/types";
import { Icon } from "@/shared/Icon";
import { Saut } from "@/shared/Saut";

const APERCU = 3;

const quand = (iso: string) =>
  new Date(iso).toLocaleString("fr-FR", {
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });

const signe = (n: number) => (n > 0 ? `+${n}` : `−${-n}`);

/** Compter un matériel : chaque appui est un mouvement signé, mis en file. Deux personnes
 *  peuvent compter en même temps, même hors ligne : les mouvements s'additionnent. */
export function QuantiteBlock({
  equipmentId,
  quantite,
}: {
  equipmentId: number;
  quantite: QuantiteDetail;
}) {
  const { user } = useAuth();
  const [local, setLocal] = useState(quantite);
  const [tout, setTout] = useState(false);

  // La fiche peut venir du cache : on y ajoute ce que ce téléphone n'a pas encore envoyé,
  // sinon revenir sur la fiche hors ligne montrerait l'ancien nombre et on recompterait.
  useEffect(() => {
    let actif = true;
    setLocal(quantite);
    void deltaEnAttente(equipmentId)
      .then((delta) => actif && delta !== 0 && setLocal((q) => ajouter(q, delta)))
      .catch(() => {});
    return () => {
      actif = false;
    };
  }, [equipmentId, quantite]);

  async function bouger(delta: number) {
    const mouvement: Mouvement = {
      id: -Date.now(),
      membre_id: user?.id ?? null,
      membre_nom: user ? [user.prenom, user.nom].filter(Boolean).join(" ") || user.email : null,
      delta,
      note: null,
      presta_id: null,
      date: new Date().toISOString(),
    };
    setLocal((q) => ({ ...ajouter(q, delta), historique: [mouvement, ...q.historique] }));
    await syncEngine.enqueue("quantite_delta", { equipment_id: equipmentId, delta });
  }

  const ecart = texteEcart(local);
  const lignes = tout ? local.historique : local.historique.slice(0, APERCU);
  const reste = local.historique.length - lignes.length;

  return (
    <section className="space-y-4 border-t border-line pt-5">
      <h2 className="titre-section">Quantité</h2>
      <div className="flex items-center justify-between gap-4 py-2">
        <button
          type="button"
          onClick={() => void bouger(-1)}
          aria-label="Retirer une unité"
          disabled={local.actuelle <= 0}
          className="touche flex h-14 w-14 flex-none items-center justify-center rounded-full border border-line-strong text-fg disabled:opacity-30"
        >
          <Icon name="remove" className="text-2xl" />
        </button>
        <p className="min-w-0 text-center" aria-live="polite">
          <span className="block text-5xl font-bold tabular-nums" data-testid="quantite-actuelle">
            <Saut valeur={local.actuelle}>{local.actuelle}</Saut>
          </span>
          {local.unite && <span className="block truncate text-fg-muted">{local.unite}</span>}
        </p>
        <button
          type="button"
          onClick={() => void bouger(+1)}
          aria-label="Ajouter une unité"
          className="touche flex h-14 w-14 flex-none items-center justify-center rounded-full bg-accent text-accent-on"
        >
          <Icon name="add" className="text-2xl" />
        </button>
      </div>

      {(ecart || local.seuil_alerte !== null) && (
        <div className="space-y-1 text-center text-sm text-fg-muted">
          {ecart && <p className={local.ecart! < 0 ? "text-danger-fg" : ""}>{ecart}</p>}
          {local.seuil_alerte !== null && (
            <p className={local.stock_bas ? "font-medium text-warning-fg" : ""}>
              {local.stock_bas ? "Stock bas, alerte" : "Alerte"} à {local.seuil_alerte} ou moins
            </p>
          )}
        </div>
      )}

      {lignes.length > 0 && (
        <div>
          <ul className="divide-y divide-line">
            {lignes.map((m) => (
              <li key={m.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                <div className="min-w-0">
                  <p className="truncate">{m.note ?? m.membre_nom ?? "Auteur inconnu"}</p>
                  <p className="text-xs text-fg-muted">
                    {m.note && m.membre_nom ? `${m.membre_nom}, ` : ""}
                    {quand(m.date)}
                  </p>
                </div>
                <span className="flex-none font-semibold tabular-nums">{signe(m.delta)}</span>
              </li>
            ))}
          </ul>
          {reste > 0 && (
            <button
              type="button"
              onClick={() => setTout(true)}
              className="h-11 text-sm font-medium text-accent-fg"
            >
              Voir {reste > 1 ? `les ${reste} mouvements précédents` : "le mouvement précédent"}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
