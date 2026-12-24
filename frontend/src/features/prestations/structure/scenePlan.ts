import { Box3, Matrix4, Vector3, type BufferGeometry, type Mesh, type Object3D } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import type { ObjetScene } from "./etats";

/** Les exemplaires d'une même géométrie, dessinés d'un seul coup. */
export interface Lot {
  geometrie: BufferGeometry;
  decor: boolean;
  /** Pour chaque exemplaire, l'indice de son objet dans `objets`. */
  objets: number[];
  matrices: Matrix4[];
}

export interface ScenePlan {
  objets: ObjetScene[];
  /** Encombrement de chaque objet, dans l'ordre d'`objets`. */
  boites: Box3[];
  lots: Lot[];
}

/** Lit la scène préparée par l'API (`services/scene3d.py`) : un nœud par objet du plan. */
export async function lireScene(donnees: ArrayBuffer): Promise<ScenePlan> {
  const { scene } = await new GLTFLoader().parseAsync(donnees, "");
  return preparer(scene);
}

export function preparer(racine: Object3D): ScenePlan {
  racine.updateMatrixWorld(true);
  const plan: ScenePlan = { objets: [], boites: [], lots: [] };
  const lots = new Map<string, Lot>();
  for (const noeud of racine.children) {
    const objet = noeud.userData as ObjetScene;
    const boite = new Box3();
    const indice = plan.objets.length;
    noeud.traverse((n) => {
      const { isMesh, geometry, matrixWorld } = n as Mesh;
      if (!isMesh) return;
      if (!geometry.boundingBox) geometry.computeBoundingBox();
      boite.union(geometry.boundingBox!.clone().applyMatrix4(matrixWorld));
      const decor = objet.genre === "decor";
      const cle = `${geometry.uuid} ${decor}`;
      let lot = lots.get(cle);
      if (!lot) lots.set(cle, (lot = { geometrie: geometry, decor, objets: [], matrices: [] }));
      lot.objets.push(indice);
      lot.matrices.push(matrixWorld.clone());
    });
    if (boite.isEmpty()) continue;
    plan.objets.push(objet);
    plan.boites.push(boite);
  }
  plan.lots = [...lots.values()];
  return plan;
}

export function liberer(plan: ScenePlan): void {
  for (const lot of plan.lots) lot.geometrie.dispose();
}

/** Coins de tout ce qui compte pour le cadrage : le matériel. Le décor (murs, poteaux de la
 *  salle) peut être loin et n'y entre que s'il est seul. */
export function coinsACadrer(plan: ScenePlan): Vector3[] {
  const materiel = plan.boites.filter((_, i) => plan.objets[i].genre !== "decor");
  return (materiel.length > 0 ? materiel : plan.boites).flatMap(({ min, max }) =>
    [min.x, max.x].flatMap((x) =>
      [min.y, max.y].flatMap((y) => [min.z, max.z].map((z) => new Vector3(x, y, z))),
    ),
  );
}

/** Où placer la caméra, tournée dans une direction donnée, pour que tous les points tiennent
 *  juste dans l'image. `direction` va des points vers la caméra ; `champ` est l'angle de vue
 *  vertical, en radians. */
export function cadrer(
  points: Vector3[],
  direction: Vector3,
  champ: number,
  rapport: number,
): { position: Vector3; cible: Vector3 } {
  const z = direction.clone().normalize();
  const x = new Vector3(0, 1, 0).cross(z).normalize();
  const y = z.clone().cross(x);
  const tan = { x: Math.tan(champ / 2) * rapport, y: Math.tan(champ / 2) };
  // Chaque bord de l'image est un plan : le point qui le touche fixe sa place.
  const bord = (axe: Vector3, t: number) => Math.max(...points.map((p) => p.dot(axe) + t * p.dot(z)));
  const [droite, gauche] = [bord(x, tan.x), bord(x.clone().negate(), tan.x)];
  const [haut, bas] = [bord(y, tan.y), bord(y.clone().negate(), tan.y)];
  const profondeurs = points.map((p) => p.dot(z));
  const milieu = (Math.min(...profondeurs) + Math.max(...profondeurs)) / 2;
  const recul = Math.max(
    (droite + gauche) / (2 * tan.x),
    (haut + bas) / (2 * tan.y),
    // Un point seul n'a pas de taille : on garde de quoi le voir en entier.
    milieu + 1,
  );
  const placer = (profondeur: number) =>
    new Vector3()
      .addScaledVector(x, (droite - gauche) / 2)
      .addScaledVector(y, (haut - bas) / 2)
      .addScaledVector(z, profondeur);
  return { position: placer(recul), cible: placer(milieu) };
}
