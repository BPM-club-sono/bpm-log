export type Role = "Admin" | "Staff" | "Tech";

export interface Membre {
  id: number;
  nom: string | null;
  prenom: string | null;
  email: string;
  role: Role;
}

export type StatutEquipment =
  | "Fonctionnel"
  | "En_Panne"
  | "En_Reparation"
  | "Perdu"
  | "Reforme";

export interface Equipment {
  id: number;
  barcode_uid: string;
  nom: string;
  nom_court?: string | null;
  categorie_id: number | null;
  emplacement_id: number | null;
  statut_actuel: StatutEquipment;
  created_at: string;
}

/** Catégorie en arbre : `parent_id` null = racine. Hérite des champs de ses ancêtres. */
export interface Categorie {
  id: number;
  nom: string;
  description: string | null;
  parent_id: number | null;
  /** « Son › Ampli » : la catégorie précédée de ses ancêtres. */
  chemin: string | null;
}

export type TypeChampSpec = "nombre" | "texte" | "choix" | "oui_non";
export type SensConnectique = "entree" | "sortie";

export interface ChampSpec {
  id: number;
  nom: string;
  type: TypeChampSpec;
  unite: string | null;
  options: string[];
  categorie_id: number;
  categorie_nom: string;
  /** Défini sur un ancêtre (liste demandée avec `herites=true`). */
  herite: boolean;
  ordre: number;
  nb_valeurs: number;
}

export interface Connecteur {
  id: number;
  nom: string;
  nb_utilisations: number;
}

export interface ConnectiqueIn {
  connecteur_id: number;
  sens: SensConnectique;
  quantite: number;
}

export interface Connectique extends ConnectiqueIn {
  connecteur_nom: string;
}

export interface ValeurSpec {
  champ_id: number;
  nom: string;
  type: TypeChampSpec;
  unite: string | null;
  options: string[];
  /** Catégorie (la cible ou l'un de ses ancêtres) qui définit le champ. */
  categorie_id: number;
  categorie_nom: string;
  valeur: string | null;
}

export interface Specs {
  /** « modele » : specs du modèle ; « equipement » : specs propres d'un item sans modèle. */
  source: "modele" | "equipement";
  modele_id: number | null;
  categorie_id: number | null;
  categorie_chemin: string | null;
  poids: number | null;
  longueur: number | null;
  largeur: number | null;
  hauteur: number | null;
  prix_interne: number | null;
  prix_externe: number | null;
  valeurs: ValeurSpec[];
  connectiques: Connectique[];
}

export interface SpecsWrite {
  poids?: number | null;
  longueur?: number | null;
  largeur?: number | null;
  hauteur?: number | null;
  prix_interne?: number | null;
  prix_externe?: number | null;
  valeurs?: Record<number, string | null>;
  connectiques?: ConnectiqueIn[];
}

/** Modèle commercial (MH-100…) : regroupe les unités identiques. */
export interface Modele {
  id: number;
  nom: string;
  nom_court?: string | null;
  marque: string | null;
  categorie_id: number | null;
  categorie_nom?: string | null;
  categorie_chemin?: string | null;
  nb_unites?: number;
  description?: string | null;
}

/** Réponse de la création en série (Parc ou prestation). */
export interface SerieCreee {
  ids: number[];
  noms: string[];
  modele_id: number | null;
}

/** Ligne du mode « par modèle » d'une prestation (une par modèle × loueur). */
export interface ModeleDispo {
  modele_id: number;
  nom: string;
  nom_court?: string | null;
  marque: string | null;
  categorie_id: number | null;
  /** Null = matériel BPM. */
  fournisseur_id: number | null;
  fournisseur_nom: string | null;
  /** Trigramme du loueur (badge). */
  fournisseur_code?: string | null;
  dispo: number;
  total: number;
  alloues: number;
  /** Allocations retirables sans risque (planifiées, hors flight alloué). */
  retirables_libres: number;
  /** Toutes les allocations retirables (reçues/sorties ou en flight : `force`). */
  retirables: number;
}

export type GenreObjetPlan =
  | "pont"
  | "projecteur"
  | "ecran"
  | "praticable"
  | "son"
  | "decor"
  | "autre";

/** Un type d'objet d'un plan Vectorworks, face au Parc et à la prestation. */
export interface LignePlan {
  genre: GenreObjetPlan;
  nom: string;
  objets: number;
  /** Unités à prévoir : comme `objets`, sauf un écran, compté en dalles. */
  prevu: number;
  /** Écrans aux dimensions illisibles, absents de `prevu`. */
  illisibles: number;
  ignore: boolean;
  /** Modèle choisi (ou type ignoré) à la main, et non proposé par une règle. */
  memorise: boolean;
  modele_id: number | null;
  modele_nom: string | null;
  /** Répartition : `bpm` (= `deja` + `a_ajouter`), `loue` déjà dans la prestation et
   *  `a_louer` font `prevu`. */
  bpm: number;
  /** Le plus que BPM puisse fournir. */
  bpm_max: number;
  /** Unités du modèle que BPM possède, libres ou non. */
  bpm_parc: number;
  deja: number;
  /** Unités BPM libres que l'ajout prendra. */
  a_ajouter: number;
  loue: number;
  a_louer: number;
  /** Unités de la prestation au-delà de ce que le plan demande. */
  en_trop: number;
  loueurs: string[];
  repartition_manuelle: boolean;
  /** Un nouvel export a changé la quantité : le choix à la main est annulé. */
  repartition_perimee: boolean;
  /** Référence retenue : choisie à la main, sinon la première « sûre ». */
  reference: ReferencePlan | null;
  reference_choisie: boolean;
  propositions: ReferencePlan[];
  a_choisir: boolean;
}

/** Une référence chez un loueur ; `article_id` nul = ligne libre, sous le nom du plan. */
export interface ReferencePlan {
  fournisseur_id: number;
  fournisseur_nom: string;
  article_id: number | null;
  article_nom: string | null;
  marque: string | null;
  declinaison_id: number | null;
  declinaison_code: string | null;
  declinaison_libelle: string | null;
  url: string | null;
  rubrique: string | null;
  confiance: "sur" | "probable" | null;
  motif: "modele" | "code" | "nom" | "proche" | "equivalent" | null;
  retiree: boolean;
}

/** Ce que le dernier export change pour un type d'objet. */
export interface EcartPlan {
  genre: GenreObjetPlan;
  nom: string;
  ajoutes: number;
  retires: number;
  deplaces: number;
}

export interface PlanMvr {
  nom_fichier: string;
  source: string;
  importe_le: string;
  importe_par: string | null;
  presta_datee: boolean;
  lignes: LignePlan[];
  decor: number;
  /** Null au premier import, vide si le nouvel export est identique. */
  ecarts: EcartPlan[] | null;
  catalogue_vide: boolean;
}

/** La demande de devis à un loueur, calculée à partir des choix du plan. */
export interface Demande {
  prestation: string;
  date_debut: string | null;
  date_fin: string | null;
  responsable: string | null;
  fournisseur: string;
  contact: string | null;
  rubriques: {
    nom: string;
    articles: {
      nom: string;
      declinaison: string | null;
      code: string | null;
      url: string | null;
      quantite: number;
    }[];
  }[];
  libres: { genre: GenreObjetPlan; nom: string; quantite: number }[];
  retirees: { nom: string; quantite: number }[];
  a_choisir: number;
  /** Écrans du plan aux dimensions illisibles, donc comptés nulle part. */
  illisibles: number;
}

export interface Emplacement {
  id: number;
  nom: string;
  zone_stockage: string | null;
  parent_id?: number | null;
}

export type TypePrestation = "Interne" | "Externe";
export type StatutPrestation =
  | "Ebauche"
  | "En_preparation"
  | "En_cours"
  | "Terminee";
export type StatutAllocation = "Planifie" | "Sorti" | "Retourne";

export interface Prestation {
  id: number;
  nom: string;
  type: TypePrestation;
  client_nom: string | null;
  // Dates jour-près au format ISO `YYYY-MM-DD` (cf. lib/prestationDate).
  date_debut: string | null;
  date_fin: string | null;
  statut: StatutPrestation;
  responsable_membre_id: number | null;
}

export interface Allocation {
  id: number;
  presta_id: number;
  equipment_id: number;
  quantite: number;
  quantite_sortie: number;
  quantite_retournee: number;
  statut: StatutAllocation;
  /** Choix fait à la clôture (null hors clôture ou sans écart). */
  decision_cloture?: ClotureDecision | null;
  equipment_nom: string | null;
  equipment_nom_court?: string | null;
  equipment_barcode: string | null;
  equipment_externe?: boolean;
  fournisseur_id?: number | null;
  fournisseur_nom?: string | null;
  /** Trigramme du loueur (badge) ; null s'il n'en a pas. */
  fournisseur_code?: string | null;
  equipment_contenant_id?: number | null;
  /** Statut actuel de l'unité (signale une unité tombée en panne depuis). */
  equipment_statut?: StatutEquipment | null;
  /** Absente des copies hors ligne d'avant décembre 2026. */
  equipment_categorie_id?: number | null;
  /** Modèle de l'unité (regroupement par modèle dans la vue détail). */
  equipment_modele_id?: number | null;
  equipment_modele_nom?: string | null;
  equipment_modele_nom_court?: string | null;
  equipment_modele_marque?: string | null;
  /** Prix (selon le tarif de la prestation) et poids d'une unité. */
  prix_unitaire?: number | null;
  poids_unitaire?: number | null;
  /** Réponse d'ajout d'un flight : items du contenu non alloués (HS, pris). */
  contenu_ignore?: number;
}

export interface TotalConnectique {
  connecteur_id: number;
  connecteur_nom: string;
  sens: SensConnectique;
  quantite: number;
}

export interface TotauxPresta {
  tarif: "interne" | "externe";
  /** Figés à la clôture (sauf les connectiques). */
  fige: boolean;
  poids_total: number;
  nb_sans_poids: number;
  prix_total: number;
  nb_sans_prix: number;
  connectiques: TotalConnectique[];
}

export interface PrestationDetail extends Prestation {
  allocations: Allocation[];
  /** Absent des détails mis en cache avant l'ajout des totaux. */
  totaux?: TotauxPresta;
}

export type ClotureDecision = "retourne" | "perdu" | "casse" | "ouvert";

// --- Parc unifié & fiche équipement (refonte pré-prod) ---

/** Présent quand le matériel se compte (câbles d'un flight, rouleaux de barnier).
 *  Sans lui, une fiche = un objet. */
export interface Quantite {
  /** Somme des mouvements ; peut passer sous zéro si deux personnes retirent hors ligne. */
  actuelle: number;
  quantite_attendue: number | null;
  /** Actuelle moins attendue. */
  ecart: number | null;
  seuil_alerte: number | null;
  unite: string | null;
  stock_bas: boolean;
}

export interface Mouvement {
  id: number;
  membre_id: number | null;
  membre_nom: string | null;
  delta: number;
  note: string | null;
  presta_id: number | null;
  date: string;
}

export interface QuantiteDetail extends Quantite {
  historique: Mouvement[];
}

export interface EquipmentListItem {
  id: number;
  barcode_uid: string;
  nom: string;
  nom_court?: string | null;
  categorie_id: number | null;
  categorie_nom: string | null;
  modele_id?: number | null;
  modele_nom?: string | null;
  modele_nom_court?: string | null;
  emplacement_id: number | null;
  emplacement_nom: string | null;
  contenant_id?: number | null;
  contenant_nom?: string | null;
  est_contenant?: boolean;
  statut_actuel: StatutEquipment;
  photo_url: string | null;
  externe: boolean;
  /** Null = matériel BPM. */
  fournisseur_id?: number | null;
  fournisseur_nom?: string | null;
  /** Trigramme du loueur (badge). */
  fournisseur_code?: string | null;
  archive?: boolean;
  quantite: Quantite | null;
  /** Avec `?pour_presta=` : prestation aux dates chevauchantes qui tient l'unité. */
  occupe_par?: { presta_id: number; presta_nom: string } | null;
}

export interface LocationInfo {
  fournisseur_id: number | null;
  fournisseur_nom: string | null;
  reference_devis: string | null;
}

export interface TicketHistoryItem {
  id: number;
  description_panne: string | null;
  avancement: string;
  cout_estime: number | null;
  date_declaration: string;
  date_resolution: string | null;
}

export type AvancementTicket =
  | "A_faire"
  | "En_cours"
  | "En_attente_de_piece"
  | "Resolu";

export type TypeEvenementTicket =
  | "Commentaire"
  | "Changement_Statut"
  | "Changement_Cout"
  | "Ajout_Photo"
  | "Changement_Assignation";

export interface MembreLite {
  id: number;
  nom: string | null;
  prenom: string | null;
  role: Role;
}

export interface TicketPhoto {
  id: number;
  ticket_id: number;
  chemin: string;
  created_at: string;
  url: string;
}

export interface TicketEvenement {
  id: number;
  type: TypeEvenementTicket;
  commentaire: string | null;
  valeur_avant: string | null;
  valeur_apres: string | null;
  created_at: string;
  auteur: MembreLite | null;
}

export interface TicketListItem {
  id: number;
  equipment_id: number;
  equipment_nom: string;
  equipment_nom_court?: string | null;
  equipment_barcode: string;
  avancement: AvancementTicket;
  description_panne: string | null;
  cout_estime: number | null;
  date_declaration: string;
  date_resolution: string | null;
  declarant: MembreLite | null;
  assigne: MembreLite | null;
  nb_photos: number;
}

export interface TicketDetail {
  id: number;
  equipment_id: number;
  equipment_nom: string;
  equipment_nom_court?: string | null;
  equipment_barcode: string;
  avancement: AvancementTicket;
  description_panne: string | null;
  cout_estime: number | null;
  date_declaration: string;
  date_resolution: string | null;
  declarant: MembreLite | null;
  assigne: MembreLite | null;
  photos: TicketPhoto[];
  evenements: TicketEvenement[];
}

export interface ScanHistoryItem {
  id: number;
  type_action: string;
  contexte: string | null;
  membre_nom: string | null;
  emplacement_destination_id: number | null;
  date_scan: string;
}

export interface PathSegment {
  kind: "emplacement" | "contenant";
  id: number;
  nom: string;
}

export interface EquipmentDetail {
  id: number;
  barcode_uid: string;
  nom: string;
  nom_court?: string | null;
  categorie_id: number | null;
  categorie_nom: string | null;
  modele_id?: number | null;
  modele_nom?: string | null;
  emplacement_id: number | null;
  emplacement_nom: string | null;
  contenant_id?: number | null;
  contenant_nom?: string | null;
  est_contenant?: boolean;
  remarque?: string | null;
  chemin?: PathSegment[];
  contenu?: EquipmentListItem[];
  statut_actuel: StatutEquipment;
  photo_url: string | null;
  externe: boolean;
  archive?: boolean;
  created_at: string;
  quantite: QuantiteDetail | null;
  location: LocationInfo | null;
  tickets: TicketHistoryItem[];
  scans: ScanHistoryItem[];
}

export interface Fournisseur {
  id: number;
  nom: string;
  /** Trigramme qui préfixe les références du matériel loué ici (ex. NOV). */
  code?: string | null;
  contact: string | null;
  favori?: boolean;
  /** Clé du lecteur de son site ; absent = pas de catalogue en ligne. */
  catalogue?: string | null;
}

// --- Catalogues en ligne des fournisseurs ---

export interface EtatCatalogue {
  fournisseur_id: number;
  catalogue: string | null;
  sync_active: boolean;
  en_cours: boolean;
  debut: string | null;
  fin: string | null;
  dernier_succes: string | null;
  nb_a_lire: number;
  nb_lus: number;
  erreur: string | null;
  nb_articles: number;
}

export interface ArticleResume {
  id: number;
  fournisseur_id: number;
  nom: string;
  marque: string | null;
  sous_titre: string | null;
  rubrique: string | null;
  retire_le: string | null;
}

export interface Declinaison {
  id: number;
  code: string;
  libelle: string;
  retire_le: string | null;
}

export interface ArticleDetail extends ArticleResume {
  fournisseur_nom: string;
  url: string;
  description: string | null;
  infos: string | null;
  poids: number | null;
  longueur: number | null;
  largeur: number | null;
  hauteur: number | null;
  lu_le: string;
  declinaisons: Declinaison[];
  modeles: { modele_id: number; modele_nom: string; declinaison_id: number | null }[];
}

export interface ReferenceFournisseur {
  fournisseur_id: number;
  fournisseur_nom: string;
  article_id: number;
  article_nom: string;
  url: string;
  retire_le: string | null;
  declinaison_id: number | null;
  declinaison_code: string | null;
  declinaison_libelle: string | null;
}

// --- Tableau de bord d'accueil ---

export interface ParcStats {
  total_actif: number;
  fonctionnel: number;
  en_panne: number;
  en_reparation: number;
  perdu: number;
  pourcentage_sante: number;
  tickets_ouverts: number;
  tickets_non_assignes: number;
  stocks_bas: number;
}

export interface PrestationCourante {
  id: number;
  nom: string;
  type: TypePrestation;
  client_nom: string | null;
  date_debut: string | null;
  date_fin: string | null;
  statut: StatutPrestation;
  responsable_nom: string | null;
  nb_objets: number;
  a_venir: boolean;
}

export interface PrestationApercu {
  id: number;
  nom: string;
  type: TypePrestation;
  client_nom: string | null;
  date_debut: string | null;
  date_fin: string | null;
  statut: StatutPrestation;
  responsable_nom: string | null;
  nb_objets: number;
  qte_prevue: number;
  qte_sortie: number;
  qte_retournee: number;
  a_venir: boolean;
}

export type CategorieActivite = "reparation" | "scan" | "statut";

/** Profil de vue de l'accueil, choisi dans le Profil (stocké en local). */
export type DashboardMode = "evenementiel" | "maintenance";

export interface ActiviteItem {
  id: string;
  categorie: CategorieActivite;
  titre: string;
  equipment_id: number;
  equipment_nom: string;
  equipment_nom_court?: string | null;
  membre_nom: string | null;
  contexte: string | null;
  date: string;
  ticket_id: number | null;
}

export interface DashboardData {
  parc: ParcStats;
  prestation: PrestationCourante | null;
  prestations: PrestationApercu[];
  activite: ActiviteItem[];
}


export interface LocationRendue {
  equipment_id: number;
  nom: string;
  fournisseur_nom: string | null;
  raison: string | null;
}

export interface LocationsRendues {
  archivables: LocationRendue[];
  gardes: LocationRendue[];
}
