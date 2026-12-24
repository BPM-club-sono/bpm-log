import type { EcartPlan, GenreObjetPlan, LignePlan, ReferencePlan } from "@/lib/types";
import type { Ton } from "@/shared/Badge";

const TITRES: Record<GenreObjetPlan, string> = {
  pont: "Ponts",
  projecteur: "Projecteurs",
  ecran: "Écrans",
  praticable: "Praticables",
  autre: "Autres objets",
  son: "Son",
  decor: "Décor",
};

const s = (n: number) => (n > 1 ? "s" : "");

/** Identifie un type du plan d'un export à l'autre ; la sélection (liste, vue 3D) la porte. */
export function cleLigne(l: { genre: GenreObjetPlan; nom: string }): string {
  return `${l.genre} ${l.nom}`;
}

export function cleReference(r: ReferencePlan): string {
  return `${r.fournisseur_id}/${r.article_id ?? ""}/${r.declinaison_id ?? ""}`;
}

/** Une section par genre, dans l'ordre reçu de l'API. */
export function grouperPlan(
  lignes: LignePlan[],
): { genre: GenreObjetPlan; titre: string; lignes: LignePlan[] }[] {
  const genres = [...new Set(lignes.map((l) => l.genre))];
  return genres.map((genre) => ({
    genre,
    titre: TITRES[genre],
    lignes: lignes.filter((l) => l.genre === genre),
  }));
}

/** D'où viennent les pièces d'une ligne. */
export function destinations(l: LignePlan): { ton: Ton; icon?: string; label: string }[] {
  if (l.genre === "son") return [{ ton: "neutre", label: "Indicatif" }];
  if (l.ignore) return [{ ton: "neutre", label: "Ignoré" }];
  const etats: { ton: Ton; icon?: string; label: string }[] = [];
  if (l.bpm > 0) {
    etats.push({
      ton: "success",
      icon: l.a_ajouter === 0 ? "check" : undefined,
      label: `${l.bpm} BPM`,
    });
  }
  if (l.loue > 0)
    etats.push({ ton: "neutre", icon: "check", label: `${l.loue} déjà loué${s(l.loue)}` });
  if (l.a_louer > 0) {
    etats.push(
      l.reference && !l.reference.retiree
        ? { ton: "neutre", label: `${l.a_louer} ${l.reference.fournisseur_nom}` }
        : { ton: "warning", icon: "warning", label: `${l.a_louer} à choisir` },
    );
    if (l.reference?.retiree) etats.push({ ton: "danger", icon: "warning", label: "Retirée" });
  }
  return etats;
}

/** Colonne de gauche : ce type est-il réglé ? */
export function iconeLigne(l: LignePlan): string {
  if (l.genre === "son") return "speaker";
  if (l.ignore) return "remove";
  return l.a_choisir ? "radio_button_unchecked" : "check_circle";
}

export interface BilanPlan {
  prevu: number;
  bpm: number;
  /** Unités BPM que l'ajout prendra. */
  aAjouter: number;
  /** Déjà loué dans la prestation. */
  loue: number;
  loueurs: { id: number; nom: string; n: number }[];
  aChoisir: number;
}

/** Le plan en quelques nombres. Le son et ce qu'on ignore n'y comptent pas. */
export function bilanPlan(lignes: LignePlan[]): BilanPlan {
  const bilan = { prevu: 0, bpm: 0, aAjouter: 0, loue: 0, aChoisir: 0 };
  const loueurs = new Map<number, BilanPlan["loueurs"][number]>();
  for (const l of lignes) {
    if (l.genre === "son" || l.ignore) continue;
    bilan.prevu += l.prevu;
    bilan.bpm += l.bpm;
    bilan.aAjouter += l.a_ajouter;
    bilan.loue += l.loue;
    if (l.a_louer === 0) continue;
    if (!l.reference || l.reference.retiree) bilan.aChoisir += l.a_louer;
    else {
      const { fournisseur_id: id, fournisseur_nom: nom } = l.reference;
      loueurs.set(id, { id, nom, n: (loueurs.get(id)?.n ?? 0) + l.a_louer });
    }
  }
  return { ...bilan, loueurs: [...loueurs.values()] };
}

/** Le type « à choisir » qui suit `cle` dans la liste, en repartant du haut au besoin. */
export function prochainAChoisir(lignes: LignePlan[], cle: string): string | null {
  const i = lignes.findIndex((l) => cleLigne(l) === cle);
  const suite = [...lignes.slice(i + 1), ...lignes.slice(0, Math.max(i, 0))];
  const suivante = suite.find((l) => l.a_choisir);
  return suivante ? cleLigne(suivante) : null;
}

/** La ligne telle qu'elle sera après un choix, pour l'écran qui n'attend pas le serveur. */
export function avecReference(l: LignePlan, reference: ReferencePlan): LignePlan {
  return { ...l, reference, reference_choisie: true, a_choisir: false };
}

export function avecBpm(l: LignePlan, bpm: number): LignePlan {
  const a_louer = l.prevu - l.loue - bpm;
  return {
    ...l,
    bpm,
    a_ajouter: Math.max(0, bpm - l.deja),
    a_louer,
    a_choisir: a_louer > 0 && (!l.reference || l.reference.retiree),
  };
}

export function nomReference(r: ReferencePlan | undefined, l: LignePlan | null): string {
  if (!r) return "";
  if (r.article_id === null) return `Ligne libre : ${l?.nom ?? ""}`;
  return [r.article_nom, r.declinaison_libelle].filter(Boolean).join(", ");
}

/** Les références à montrer : la retenue d'abord si aucune règle ne la propose, puis les
 *  propositions, rangées par loueur dans l'ordre où chacun apparaît. */
export function optionsParLoueur(
  l: LignePlan,
): { fournisseur_id: number; nom: string; options: ReferencePlan[] }[] {
  const options = [...l.propositions];
  const retenue = l.reference;
  if (retenue && !options.some((o) => cleReference(o) === cleReference(retenue))) {
    options.unshift(retenue);
  }
  const groupes = new Map<number, ReferencePlan[]>();
  for (const o of options) {
    groupes.set(o.fournisseur_id, [...(groupes.get(o.fournisseur_id) ?? []), o]);
  }
  return [...groupes].map(([fournisseur_id, refs]) => ({
    fournisseur_id,
    nom: refs[0].fournisseur_nom,
    options: refs,
  }));
}

const MOTIFS: Record<NonNullable<ReferencePlan["motif"]>, string> = {
  modele: "lié à ce modèle du Parc",
  code: "même code de pièce",
  nom: "même nom",
  proche: "nom proche",
  equivalent: "code cité en équivalent",
};

export const motifReference = (r: ReferencePlan): string | null =>
  r.motif ? MOTIFS[r.motif] : null;

/** « 2 ajoutés, 1 déplacé ». */
export function resumeEcart(e: EcartPlan): string {
  return [
    e.ajoutes > 0 && `${e.ajoutes} ajouté${s(e.ajoutes)}`,
    e.retires > 0 && `${e.retires} retiré${s(e.retires)}`,
    e.deplaces > 0 && `${e.deplaces} déplacé${s(e.deplaces)}`,
  ]
    .filter(Boolean)
    .join(", ");
}
