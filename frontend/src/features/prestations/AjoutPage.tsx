import { useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { useAuth } from "@/app/AuthContext";
import { AutresFournisseurs } from "@/features/materiel/AutresFournisseurs";
import { BPM, optionsFournisseur, TOUS } from "@/features/materiel/filtreFournisseur";
import type { Allocation } from "@/lib/types";
import { useEnLigne } from "@/lib/useEnLigne";
import { Entete } from "@/shared/Entete";
import { Squelette } from "@/shared/Squelette";
import { BarreMateriel } from "@/features/materiel/BarreMateriel";
import { HorsLigne, ParcInjoignable } from "./EtatsParc";
import { ETATS_PARC, filtrerLignes, fourniLigne, photographier } from "./filtresMateriel";
import { MenuMateriel } from "@/features/materiel/MenuMateriel";
import { NouvelleFiche } from "./NouvelleFiche";
import { ParcListe } from "./ParcListe";
import { grouper } from "@/features/materiel/categories";
import { Groupes } from "@/features/materiel/Groupes";
import { chercherParc, lignesParc } from "./rechercheMateriel";
import { useEntreeCode } from "./useAllouer";
import { useCategories } from "@/features/materiel/useCategories";
import { useFiltresMateriel } from "@/features/materiel/useFiltresMateriel";
import { useParc } from "./useParc";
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
  const lignes = useMemo(() => (parc ? lignesParc(parc.modeles, parc.fiches) : []), [parc]);
  const fournisseurs = optionsFournisseur(lignes.map(fourniLigne));
  const { filtres, actifs, poser, effacer } = useFiltresMateriel(
    ETATS_PARC,
    fournisseurs,
    cats ?? [],
    BPM,
  );
  const [menu, setMenu] = useState(false);
  const [saisie, setSaisie] = useState("");
  const q = saisie.trim();
  const entreeCode = useEntreeCode(prestaId, allocs, () => Promise.all([onReload(), charger()]));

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
  const ailleurs =
    q && filtres.fournisseur !== TOUS
      ? rangeables({ ...filtres, fournisseur: TOUS }).length - rangeables(filtres).length
      : 0;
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
        fournisseurs={fournisseurs}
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
          {actifs.length > 0 && ailleurs === 0 && (
            <button
              type="button"
              onClick={effacer}
              className="mx-auto block h-11 font-medium text-accent-fg"
            >
              Effacer les filtres
            </button>
          )}
          <div>
            <AutresFournisseurs nb={ailleurs} onVoir={() => poser({ fournisseur: TOUS })} />
          </div>
        </div>
      )}
      <Groupes groupes={groupes ?? []}>
        {(items) => (
          <ParcListe
            prestaId={prestaId}
            lignes={items}
            allocs={allocs}
            onReload={() => Promise.all([onReload(), relire()])}
          />
        )}
      </Groupes>
      {!!groupes?.length && (
        <AutresFournisseurs nb={ailleurs} onVoir={() => poser({ fournisseur: TOUS })} />
      )}
      <NouvelleFiche
        prestaId={prestaId}
        q={q}
        onCree={() => Promise.all([onReload(), charger()])}
      />
    </div>
  );
}
