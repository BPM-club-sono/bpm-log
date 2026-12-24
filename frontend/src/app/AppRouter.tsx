import { lazy, Suspense } from "react";
import { createBrowserRouter, RouterProvider } from "react-router-dom";
import { AppLayout, type OptionsEcran } from "./AppLayout";
import { ProtectedRoute } from "./ProtectedRoute";

// Pages chargées en lazy → code-splitting par route (bundle initial réduit,
// chaque écran est un chunk séparé mis en cache par le service worker).
const LoginPage = lazy(() =>
  import("@/features/auth/LoginPage").then((m) => ({ default: m.LoginPage })),
);
const AuthCallbackPage = lazy(() =>
  import("@/features/auth/AuthCallbackPage").then((m) => ({ default: m.AuthCallbackPage })),
);
const HomePage = lazy(() =>
  import("@/features/home/HomePage").then((m) => ({ default: m.HomePage })),
);
const CatalogPage = lazy(() =>
  import("@/features/catalog/CatalogPage").then((m) => ({ default: m.CatalogPage })),
);
const EquipmentDetailPage = lazy(() =>
  import("@/features/equipment/EquipmentDetailPage").then((m) => ({
    default: m.EquipmentDetailPage,
  })),
);
const EquipmentCreatePage = lazy(() =>
  import("@/features/equipment/EquipmentCreatePage").then((m) => ({
    default: m.EquipmentCreatePage,
  })),
);
const ExplorerPage = lazy(() =>
  import("@/features/equipment/ExplorerPage").then((m) => ({
    default: m.ExplorerPage,
  })),
);
const ProfilePage = lazy(() =>
  import("@/features/profile/ProfilePage").then((m) => ({ default: m.ProfilePage })),
);
const ScanPage = lazy(() =>
  import("@/features/scan/ScanPage").then((m) => ({ default: m.ScanPage })),
);
const LabelsPage = lazy(() =>
  import("@/features/labels/LabelsPage").then((m) => ({ default: m.LabelsPage })),
);
const PannesPage = lazy(() =>
  import("@/features/pannes/PannesPage").then((m) => ({ default: m.PannesPage })),
);
const PannesListPage = lazy(() =>
  import("@/features/pannes/PannesListPage").then((m) => ({ default: m.PannesListPage })),
);
const TicketDetailPage = lazy(() =>
  import("@/features/pannes/TicketDetailPage").then((m) => ({ default: m.TicketDetailPage })),
);
const ConflictsPage = lazy(() =>
  import("@/features/sync/ConflictsPage").then((m) => ({ default: m.ConflictsPage })),
);
const PrestationsPage = lazy(() =>
  import("@/features/prestations/PrestationsPage").then((m) => ({
    default: m.PrestationsPage,
  })),
);
const PrestationDetailPage = lazy(() =>
  import("@/features/prestations/PrestationDetailPage").then((m) => ({
    default: m.PrestationDetailPage,
  })),
);
const PrestaCreatePage = lazy(() =>
  import("@/features/prestations/PrestaFormPage").then((m) => ({
    default: m.PrestaCreatePage,
  })),
);
const PrestaEditPage = lazy(() =>
  import("@/features/prestations/PrestaFormPage").then((m) => ({ default: m.PrestaEditPage })),
);
const AjoutPage = lazy(() =>
  import("@/features/prestations/AjoutPage").then((m) => ({ default: m.AjoutPage })),
);
const DemandePage = lazy(() =>
  import("@/features/prestations/DemandePage").then((m) => ({ default: m.DemandePage })),
);
const PlanPage = lazy(() =>
  import("@/features/prestations/PlanPage").then((m) => ({ default: m.PlanPage })),
);
const EmplacementsPage = lazy(() =>
  import("@/features/emplacements/EmplacementsPage").then((m) => ({
    default: m.EmplacementsPage,
  })),
);
const FournisseursPage = lazy(() =>
  import("@/features/fournisseurs/FournisseursPage").then((m) => ({
    default: m.FournisseursPage,
  })),
);
const CataloguePage = lazy(() =>
  import("@/features/fournisseurs/CataloguePage").then((m) => ({ default: m.CataloguePage })),
);
const GestionPage = lazy(() =>
  import("@/features/gestion/GestionPage").then((m) => ({ default: m.GestionPage })),
);
const ModelesPage = lazy(() =>
  import("@/features/modeles/ModelesPage").then((m) => ({ default: m.ModelesPage })),
);
const ModeleDetailPage = lazy(() =>
  import("@/features/modeles/ModeleDetailPage").then((m) => ({
    default: m.ModeleDetailPage,
  })),
);
const ReferentielPage = lazy(() =>
  import("@/features/referentiel/ReferentielPage").then((m) => ({
    default: m.ReferentielPage,
  })),
);

const CategorieDetailPage = lazy(() =>
  import("@/features/referentiel/CategorieDetailPage").then((m) => ({
    default: m.CategorieDetailPage,
  })),
);

function PageFallback() {
  return <p className="squelette p-8 text-center text-sm text-fg-muted">Chargement…</p>;
}

function lazyRoute(element: React.ReactNode) {
  return <Suspense fallback={<PageFallback />}>{element}</Suspense>;
}

/** Écran qui profite de la place d'un ordinateur. */
const LARGE: OptionsEcran = { large: true };
const PLEIN: OptionsEcran = { plein: true };

const router = createBrowserRouter([
  { path: "/login", element: lazyRoute(<LoginPage />) },
  { path: "/auth/callback", element: lazyRoute(<AuthCallbackPage />) },
  {
    element: <ProtectedRoute />,
    children: [
      {
        element: <AppLayout />,
        children: [
          { path: "/", element: lazyRoute(<HomePage />) },
          { path: "/scan", element: lazyRoute(<ScanPage />) },
          { path: "/inventaire", element: lazyRoute(<CatalogPage />) },
          { path: "/gestion", element: lazyRoute(<GestionPage />) },
          { path: "/inventaire/rangement", element: lazyRoute(<ExplorerPage />) },
          { path: "/inventaire/nouveau", element: lazyRoute(<EquipmentCreatePage />) },
          { path: "/inventaire/:id", element: lazyRoute(<EquipmentDetailPage />) },
          { path: "/etiquettes", element: lazyRoute(<LabelsPage />) },
          { path: "/pannes", element: lazyRoute(<PannesPage />) },
          { path: "/pannes/liste", element: lazyRoute(<PannesListPage />) },
          { path: "/pannes/:id", element: lazyRoute(<TicketDetailPage />) },
          { path: "/conflits", element: lazyRoute(<ConflictsPage />) },
          { path: "/prestations", element: lazyRoute(<PrestationsPage />) },
          { path: "/prestations/nouvelle", element: lazyRoute(<PrestaCreatePage />) },
          { path: "/prestations/:id", element: lazyRoute(<PrestationDetailPage />) },
          { path: "/prestations/:id/ajouter", element: lazyRoute(<AjoutPage />) },
          { path: "/prestations/:id/modifier", element: lazyRoute(<PrestaEditPage />) },
          { path: "/prestations/:id/plan", element: lazyRoute(<PlanPage />), handle: PLEIN },
          {
            path: "/prestations/:id/plan/demande/:fournisseurId",
            element: lazyRoute(<DemandePage />),
            handle: LARGE,
          },
          { path: "/emplacements", element: lazyRoute(<EmplacementsPage />) },
          { path: "/fournisseurs", element: lazyRoute(<FournisseursPage />) },
          { path: "/fournisseurs/:id/catalogue", element: lazyRoute(<CataloguePage />) },
          { path: "/modeles", element: lazyRoute(<ModelesPage />) },
          { path: "/modeles/:id", element: lazyRoute(<ModeleDetailPage />) },
          { path: "/referentiel", element: lazyRoute(<ReferentielPage />) },
          {
            path: "/referentiel/categories/:id",
            element: lazyRoute(<CategorieDetailPage />),
          },
          { path: "/profil", element: lazyRoute(<ProfilePage />) },
        ],
      },
    ],
  },
]);

export function AppRouter() {
  // L'écran quitté reste affiché le temps de charger le suivant, au lieu d'une page vide.
  return <RouterProvider router={router} future={{ v7_startTransition: true }} />;
}
