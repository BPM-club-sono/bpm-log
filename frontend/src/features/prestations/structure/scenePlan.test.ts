import { BoxGeometry, Group, Mesh, PerspectiveCamera, Vector3 } from "three";
import { describe, expect, it, vi } from "vitest";
import { cadrer, coinsACadrer, liberer, preparer } from "./scenePlan";

/** Une scène comme l'API la rend : un groupe par objet, ses morceaux dedans. */
function scene(...objets: { nom: string; genre?: string; x?: number[] }[]) {
  const cube = new BoxGeometry(1, 1, 1);
  const racine = new Group();
  for (const { nom, genre = "pont", x = [0] } of objets) {
    const noeud = new Group();
    noeud.userData = { uuid: nom, nom, genre, quantite: 1, boite: false };
    for (const dx of x) {
      const m = new Mesh(cube);
      m.position.x = dx;
      noeud.add(m);
    }
    racine.add(noeud);
  }
  return { racine, cube };
}

describe("preparer", () => {
  it("dessine d'un coup toutes les pièces d'une même géométrie", () => {
    const { racine, cube } = scene({ nom: "A" }, { nom: "B", x: [3, 5] });
    const plan = preparer(racine);
    expect(plan.lots).toHaveLength(1);
    expect(plan.lots[0].geometrie).toBe(cube);
    expect(plan.lots[0].objets).toEqual([0, 1, 1]);
    expect(plan.lots[0].matrices[2].elements[12]).toBe(5);
    expect(plan.boites[1].min.x).toBe(2.5);
    expect(plan.boites[1].max.x).toBe(5.5);
  });

  it("dessine le décor à part et saute un objet vide", () => {
    const { racine } = scene({ nom: "Vide", x: [] }, { nom: "Mur", genre: "decor" }, { nom: "A" });
    const plan = preparer(racine);
    expect(plan.objets.map((o) => o.nom)).toEqual(["Mur", "A"]);
    expect(plan.lots.map((l) => [l.decor, l.objets])).toEqual([
      [true, [0]],
      [false, [1]],
    ]);
  });

  it("rend sa mémoire", () => {
    const { racine, cube } = scene({ nom: "A" });
    const rendue = vi.fn();
    cube.addEventListener("dispose", rendue);
    liberer(preparer(racine));
    expect(rendue).toHaveBeenCalledOnce();
  });
});

describe("cadrage", () => {
  it("ignore le décor, sauf s'il est seul", () => {
    const loin = { nom: "Mur", genre: "decor", x: [100] };
    const max = (p: Vector3[]) => Math.max(...p.map((v) => v.x));
    expect(max(coinsACadrer(preparer(scene({ nom: "A" }, loin).racine)))).toBe(0.5);
    expect(max(coinsACadrer(preparer(scene(loin).racine)))).toBe(100.5);
  });

  it.each([0.5, 1, 2.5])("montre tout, au plus près, pour une image de rapport %d", (rapport) => {
    const points = coinsACadrer(preparer(scene({ nom: "A", x: [-4, 9] }, { nom: "B" }).racine));
    const camera = new PerspectiveCamera(35, rapport, 0.01, 1000);
    const { position, cible } = cadrer(
      points,
      new Vector3(0.5, 0.4, 1),
      (35 * Math.PI) / 180,
      rapport,
    );
    camera.position.copy(position);
    camera.lookAt(cible);
    camera.updateMatrixWorld();
    const vus = points.map((p) => p.clone().project(camera));
    const bord = Math.max(...vus.flatMap((p) => [Math.abs(p.x), Math.abs(p.y)]));
    expect(bord).toBeCloseTo(1, 5);
  });
});
