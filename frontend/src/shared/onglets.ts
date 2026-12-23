/** Plan de l'app : à quel onglet appartient chaque écran.
 *  Un nouvel écran se range ici en même temps que dans AppRouter. */
export interface Onglet {
  to: string;
  icon: string;
  label: string;
  /** Débuts d'URL du domaine. */
  domaine: string[];
}

export const ONGLETS: Onglet[] = [
  { to: "/", icon: "home", label: "Accueil", domaine: ["/profil", "/conflits"] },
  {
    to: "/prestations",
    icon: "event",
    label: "Prestations",
    domaine: ["/prestations"],
  },
  { to: "/scan", icon: "qr_code_scanner", label: "Scanner", domaine: ["/scan"] },
  {
    to: "/inventaire",
    icon: "inventory_2",
    label: "Parc",
    domaine: [
      "/inventaire",
      "/gestion",
      "/modeles",
      "/etiquettes",
      "/referentiel",
      "/emplacements",
      "/fournisseurs",
    ],
  },
  { to: "/pannes/liste", icon: "build", label: "Pannes", domaine: ["/pannes"] },
];

export function ongletActif(pathname: string): Onglet | undefined {
  return ONGLETS.find(
    (o) =>
      pathname === o.to ||
      o.domaine.some((d) => pathname === d || pathname.startsWith(`${d}/`)),
  );
}
