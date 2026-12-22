import { useAuth } from "@/app/AuthContext";
import { LigneLien } from "@/shared/LigneLien";
import { Retour } from "@/shared/Retour";

interface Entree {
  to: string;
  icon: string;
  label: string;
  hint: string;
  /** Réservé à ceux qui peuvent modifier (Admin, Staff). */
  staff?: boolean;
}

const GROUPES: { titre: string; entrees: Entree[] }[] = [
  {
    titre: "Étiqueter et ranger",
    entrees: [
      { to: "/etiquettes", icon: "qr_code_2", label: "Étiquettes", hint: "QR à imprimer" },
      { to: "/inventaire/rangement", icon: "shelves", label: "Rangement", hint: "Ce qui est rangé où" },
      {
        to: "/emplacements",
        icon: "pin_drop",
        label: "Gérer les lieux",
        hint: "Ajouter, renommer, supprimer",
        staff: true,
      },
    ],
  },
  {
    titre: "Fiches techniques",
    entrees: [
      { to: "/modeles", icon: "category", label: "Modèles", hint: "Unités par modèle" },
      {
        to: "/referentiel",
        icon: "description",
        label: "Catégories et champs",
        hint: "Champs des fiches",
        staff: true,
      },
      {
        to: "/referentiel?onglet=connecteurs",
        icon: "cable",
        label: "Connecteurs",
        hint: "Types de prises",
        staff: true,
      },
    ],
  },
  {
    titre: "Location et achat",
    entrees: [
      {
        to: "/fournisseurs",
        icon: "local_shipping",
        label: "Fournisseurs",
        hint: "Loueurs et vendeurs",
        staff: true,
      },
    ],
  },
];

/** Tout ce qui sert rarement autour du matériel, à un seul endroit : ouvert par
 *  « Gérer » dans le Parc, pour laisser la liste monter en haut de l'écran. */
export function GestionPage() {
  const { user } = useAuth();
  const canEdit = user?.role === "Admin" || user?.role === "Staff";
  return (
    <div className="space-y-5">
      <Retour to="/inventaire" label="Parc" />
      <h1 className="titre-ecran">Gérer le parc</h1>
      {GROUPES.map((g) => {
        const visibles = g.entrees.filter((e) => canEdit || !e.staff);
        if (visibles.length === 0) return null;
        return (
          <section key={g.titre} className="space-y-2">
            <h2 className="titre-section">{g.titre}</h2>
            <ul className="liste">
              {visibles.map(({ to, icon, label, hint }) => (
                <LigneLien key={to} to={to} icon={icon} label={label} hint={hint} />
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
