import { useState } from "react";
import { NomCourtField } from "@/shared/NomCourtField";
import { api, ApiError } from "@/lib/api";
import type { Categorie, Modele } from "@/lib/types";
import { Button } from "@/shared/Button";
import { CategorieSelect } from "@/shared/CategorieSelect";
import { useToast } from "@/shared/Toast";

const inputCls =
  "h-11 w-full rounded-xl border border-line-strong bg-surface px-3 text-base focus:border-accent-fg";

/** Création ou édition des infos d'un modèle (nom, marque, catégorie, description). */
export function ModeleForm({
  initial,
  categories,
  onCancel,
  onSaved,
}: {
  initial: Modele | null;
  categories: Categorie[];
  onCancel: () => void;
  onSaved: (m: Modele) => void | Promise<void>;
}) {
  const { toast } = useToast();
  const [nom, setNom] = useState(initial?.nom ?? "");
  const [nomCourt, setNomCourt] = useState(initial?.nom_court ?? "");
  const [marque, setMarque] = useState(initial?.marque ?? "");
  const [categorieId, setCategorieId] = useState<number | "">(initial?.categorie_id ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function save() {
    if (!nom.trim()) {
      setErr("Le nom est requis.");
      return;
    }
    setSaving(true);
    setErr(null);
    try {
      const body = {
        nom: nom.trim(),
        nom_court: nomCourt.trim() || null,
        marque: marque.trim() || null,
        categorie_id: categorieId === "" ? null : categorieId,
        description: description.trim() || null,
      };
      const m = initial
        ? await api<Modele>(`/modeles/${initial.id}`, { method: "PATCH", body })
        : await api<Modele>("/modeles", { method: "POST", body });
      toast(initial ? "Modèle modifié." : "Modèle créé.", "success");
      await onSaved(m);
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "Enregistrement impossible.");
    } finally {
      setSaving(false);
    }
  }

  const changeCategorie =
    initial &&
    categorieId !== (initial.categorie_id ?? "") &&
    (initial.nb_unites ?? 0) > 0;

  return (
    <div className="space-y-3 rounded-2xl border border-line bg-surface p-4">
      <h2 className="titre-section">
        {initial ? "Modifier le modèle" : "Nouveau modèle"}
      </h2>
      <label className="block space-y-1">
        <span className="text-xs font-medium text-fg-muted">Nom</span>
        <input
          value={nom}
          onChange={(e) => setNom(e.target.value)}
          placeholder="MH-100, H30V-L250…"
          className={inputCls}
        />
      </label>
      <NomCourtField value={nomCourt} onChange={setNomCourt} className={inputCls} />
      <label className="block space-y-1">
        <span className="text-xs font-medium text-fg-muted">
          Marque <span className="font-normal">(facultatif)</span>
        </span>
        <input
          value={marque}
          onChange={(e) => setMarque(e.target.value)}
          placeholder="Robe, Yamaha…"
          className={inputCls}
        />
      </label>
      <label className="block space-y-1">
        <span className="text-xs font-medium text-fg-muted">Catégorie</span>
        <CategorieSelect
          categories={categories}
          value={categorieId}
          onChange={setCategorieId}
          className={inputCls}
        />
        {changeCategorie && (
          <span className="block text-xs text-warning-fg">
            S'applique aux {initial.nb_unites} unités de ce modèle.
          </span>
        )}
      </label>
      <label className="block space-y-1">
        <span className="text-xs font-medium text-fg-muted">
          Description <span className="font-normal">(facultatif)</span>
        </span>
        <textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          rows={4}
          className="w-full rounded-xl border border-line-strong bg-surface px-3 py-2 text-base focus:border-accent-fg"
        />
      </label>
      {err && <p className="text-sm text-danger-fg">{err}</p>}
      <div className="flex gap-2">
        <Button variant="ghost" className="flex-1" onClick={onCancel}>
          Annuler
        </Button>
        <Button className="flex-1" loading={saving} onClick={() => void save()}>
          Enregistrer
        </Button>
      </div>
    </div>
  );
}
