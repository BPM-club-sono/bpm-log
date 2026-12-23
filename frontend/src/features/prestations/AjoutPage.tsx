import { useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { useAuth } from "@/app/AuthContext";
import type { Allocation } from "@/lib/types";
import { useEnLigne } from "@/lib/useEnLigne";
import { Entete } from "@/shared/Entete";
import { Squelette } from "@/shared/Squelette";
import { BarreMateriel, PucesCategorie } from "./BarreMateriel";
import { HorsLigne, ParcInjoignable } from "./EtatsParc";
import { NouvelleFiche } from "./NouvelleFiche";
import { ParcListe } from "./ParcListe";
import { chercherParc, dansCategorie, grouper, lignesParc } from "./rechercheMateriel";
import { useEntreeCode } from "./useAllouer";
import { useFiltresMateriel } from "./useFiltresMateriel";
import { useCategories, useParc } from "./useParc";
import { usePrestation } from "./usePrestation";

/** Le « + » : tout le parc à parcourir, sans avoir à savoir quoi taper. Ce qui est déjà dans
 *  la prestation porte une coche et son compte. */
export function AjoutPage() {
  const id = Number(useParams().id);
  const { user } = useAuth();
  const { detail, allocs, loading, error, load } = usePrestation(id);

  if (loading && !detail) return <Squelette fiche />;
  if (!detail) return <p className="py-8 text-center text-sm text-danger-fg">{error}</p>;

  const gere = user?.role === "Admin" || user?.role === "Staff";
  const refus = !gere
    ? "Il faut le rôle Staff pour ajouter du matériel."
    : detail.statut === "Terminee"
      ? "Prestation clôturée : rouvre-la pour ajouter du matériel."
      : null;

  return (
    <div className="space-y-4">
      <Entete
        retour={{ to: `/prestations/${id}?mode=materiel`, label: "Préparer la liste" }}
        titre="Ajouter du matériel"
      />
      {refus ? (
        <p className="text-sm text-fg-muted">{refus}</p>
      ) : (
        <ParcEntier prestaId={id} allocs={allocs} onReload={load} />
      )}
    </div>
  );
}

function ParcEntier({
  prestaId,
  allocs,
  onReload,
}: {
  prestaId: number;
  allocs: Allocation[];
  onReload: () => Promise<void>;
}) {
  const enLigne = useEnLigne();
  const cats = useCategories();
  const { parc, echec, charger, relire } = useParc(prestaId, enLigne);
  const filtres = useFiltresMateriel();
  const [saisie, setSaisie] = useState("");
  const q = saisie.trim();
  const entreeCode = useEntreeCode(prestaId, allocs, () => Promise.all([onReload(), charger()]));

  const lignes = useMemo(() => (parc ? lignesParc(parc.modeles, parc.fiches) : []), [parc]);
  const groupes = useMemo(() => {
    if (!parc || !cats) return null;
    const garde = dansCategorie(cats, filtres.categorie);
    const vues = chercherParc(lignes, parc.fiches, cats, q).filter((l) => garde(l.categorieId));
    return grouper(vues, cats, (l) => l.categorieId);
  }, [lignes, parc, cats, q, filtres.categorie]);

  if (!enLigne) return <HorsLigne />;
  return (
    <div className="space-y-4">
      <BarreMateriel
        q={saisie}
        onQ={setSaisie}
        onEntree={() => void entreeCode(q).then((ok) => ok && setSaisie(""))}
        label="Chercher du matériel à ajouter"
        filtre={filtres.categorie !== "toutes"}
        onEffacer={filtres.effacer}
      >
        <PucesCategorie
          cats={cats ?? []}
          ids={lignes.map((l) => l.categorieId)}
          valeur={filtres.categorie}
          onChange={(categorie) => filtres.poser({ categorie })}
        />
      </BarreMateriel>
      {!groupes && (echec ? <ParcInjoignable onReessayer={charger} /> : <Squelette />)}
      {groupes?.length === 0 && (
        <p className="py-4 text-center text-sm text-fg-muted">
          {q ? `Rien au parc pour « ${q} ».` : "Le parc est vide."}
        </p>
      )}
      {groupes?.map((g) => (
        <section key={g.cle} className="space-y-2">
          {g.nom && <h2 className="text-sm font-medium text-fg-muted">{g.nom}</h2>}
          <ParcListe
            prestaId={prestaId}
            lignes={g.items}
            allocs={allocs}
            onReload={() => Promise.all([onReload(), relire()])}
          />
        </section>
      ))}
      <NouvelleFiche
        prestaId={prestaId}
        q={q}
        onCree={() => Promise.all([onReload(), charger()])}
      />
    </div>
  );
}
