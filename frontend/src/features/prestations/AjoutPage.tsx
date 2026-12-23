import { useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { useAuth } from "@/app/AuthContext";
import type { Allocation } from "@/lib/types";
import { useEnLigne } from "@/lib/useEnLigne";
import { Entete } from "@/shared/Entete";
import { Squelette } from "@/shared/Squelette";
import { BarreMateriel } from "./BarreMateriel";
import { HorsLigne, ParcInjoignable } from "./EtatsParc";
import {
  ETATS_PARC,
  filtrerLignes,
  photographier,
  PROVENANCES_PARC,
} from "./filtresMateriel";
import { MenuMateriel } from "./MenuMateriel";
import { NouvelleFiche } from "./NouvelleFiche";
import { ParcListe } from "./ParcListe";
import { chercherParc, grouper, lignesParc } from "./rechercheMateriel";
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
  const { filtres, actifs, poser, effacer } = useFiltresMateriel(
    ETATS_PARC,
    PROVENANCES_PARC,
    cats ?? [],
  );
  const [menu, setMenu] = useState(false);
  const [saisie, setSaisie] = useState("");
  const q = saisie.trim();
  const entreeCode = useEntreeCode(prestaId, allocs, () => Promise.all([onReload(), charger()]));

  const lignes = useMemo(() => (parc ? lignesParc(parc.modeles, parc.fiches) : []), [parc]);
  // « Disponible » ou « Pas encore prévu » se jugent quand on filtre ou qu'on cherche. Sinon
  // la ligne qu'on vient d'ajouter disparaîtrait sous le doigt.
  const moment = `${JSON.stringify(filtres)}|${q}|${menu}|${parc !== null}`;
  const [photo, setPhoto] = useState({ moment: "", etats: photographier([], []) });
  if (photo.moment !== moment) {
    setPhoto({ moment, etats: photographier(lignes, allocs) });
  }
  const cherchees = useMemo(
    () => (parc && cats ? chercherParc(lignes, parc.fiches, cats, q) : null),
    [lignes, parc, cats, q],
  );
  const rangeables = (f: typeof filtres) =>
    filtrerLignes(cherchees ?? [], f, cats ?? [], photo.etats).map((l) => ({
      categorie_id: l.categorieId,
    }));
  const groupes =
    cherchees &&
    grouper(
      filtrerLignes(cherchees, filtres, cats ?? [], photo.etats),
      cats ?? [],
      (l) => l.categorieId,
    );

  if (!enLigne) return <HorsLigne />;
  return (
    <div className="space-y-4">
      <BarreMateriel
        q={saisie}
        onQ={setSaisie}
        onEntree={() => void entreeCode(q).then((ok) => ok && setSaisie(""))}
        label="Chercher du matériel à ajouter"
        actifs={actifs}
        onFiltrer={() => setMenu(true)}
      />
      <MenuMateriel
        ouvert={menu}
        titre="Filtrer le parc"
        mot="résultat"
        cats={cats ?? []}
        filtres={filtres}
        etats={ETATS_PARC}
        provenances={PROVENANCES_PARC}
        tout={(cherchees ?? []).map((l) => ({ categorie_id: l.categorieId }))}
        avec={rangeables}
        onPoser={poser}
        onEffacer={effacer}
        onFermer={() => setMenu(false)}
      />
      {!groupes && (echec ? <ParcInjoignable onReessayer={charger} /> : <Squelette />)}
      {groupes?.length === 0 && (
        <div className="py-4 text-center text-sm text-fg-muted">
          {q ? `Rien au parc pour « ${q} »` : actifs.length > 0 ? "Rien au parc" : "Le parc est vide"}
          {actifs.length > 0 && " avec ces filtres"}.
          {actifs.length > 0 && (
            <button
              type="button"
              onClick={effacer}
              className="mx-auto block h-11 font-medium text-accent-fg"
            >
              Effacer les filtres
            </button>
          )}
        </div>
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
