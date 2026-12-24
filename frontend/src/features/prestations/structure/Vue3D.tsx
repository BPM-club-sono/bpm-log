import { Canvas, useThree, type ThreeEvent } from "@react-three/fiber";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  SRGBColorSpace,
  Vector3,
  type Box3,
  type PerspectiveCamera,
} from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import type { LignePlan } from "@/lib/types";
import { Button } from "@/shared/Button";
import { cleLigne } from "../planMvr";
import { ETATS, etatsPieces, type EtatPiece } from "./etats";
import { cadrer, coinsACadrer, type Lot, type ScenePlan } from "./scenePlan";

/** De trois quarts, depuis la salle : la scène se lit en largeur, en hauteur, en profondeur. */
const DIRECTION = new Vector3(0.45, 0.45, 1);
/** Vide laissé autour de la structure. */
const MARGE = 0.9;
/** Au-delà, un appui est un déplacement de la vue, pas un choix. */
const TOLERANCE_CLIC = 4;

interface Props {
  scene: ScenePlan;
  lignes: LignePlan[];
  /** `cleLigne` de la ligne courante. */
  courante: string | null;
  onChoisir: (cle: string) => void;
  /** Le contexte WebGL est perdu : plus rien ne s'affichera. */
  onPerdu: () => void;
}

/** La structure du plan. Elle montre et désigne ; tout ce qu'elle fait se fait aussi dans la
 *  liste, au clavier. */
export function Vue3D({ scene, lignes, courante, onChoisir, onPerdu }: Props) {
  const couleurs = useCouleurs();
  const recadrer = useRef<() => void>(() => {});
  const [survol, setSurvol] = useState<{ objet: number; x: number; y: number } | null>(null);

  const cles = useMemo(() => scene.objets.map(cleLigne), [scene]);
  const connues = useMemo(() => new Set(lignes.map(cleLigne)), [lignes]);
  const etats = useMemo(() => etatsPieces(lignes, scene.objets), [lignes, scene]);
  const selection = useMemo(
    () => cles.flatMap((cle, i) => (cle === courante ? [i] : [])),
    [cles, courante],
  );
  const teintes = useMemo(() => {
    const choisis = new Set(selection);
    return etats.map((etat, i) => couleurs[choisis.has(i) ? "vives" : "pales"][etat]);
  }, [etats, selection, couleurs]);

  /** L'objet sous le pointeur : ce qu'on voit d'abord, sinon la boîte qui l'entoure. Les
   *  tubes d'un pont font deux pixels de large, on vise le pont et pas ses tubes. */
  const viser = (e: ThreeEvent<PointerEvent | MouseEvent>): number | null => {
    e.stopPropagation();
    const touche = e.intersections.find((i) => !i.object.userData.prise) ?? e.intersections[0];
    const objets = touche.object.userData.objets as number[];
    const objet = objets[touche.instanceId!];
    return connues.has(cles[objet]) ? objet : null;
  };

  return (
    <div className="relative h-full w-full">
      <Canvas
        frameloop="demand"
        flat
        camera={{ fov: 35, near: 0.05, far: 2000 }}
        className={survol ? "!cursor-pointer" : "!cursor-grab active:!cursor-grabbing"}
      >
        <hemisphereLight args={["#ffffff", "#777777", 2.6]} />
        <directionalLight position={[3, 5, 4]} intensity={1.8} />
        <Camera scene={scene} selection={selection} recadrer={recadrer} onPerdu={onPerdu} />
        <group
          onClick={(e) => {
            const objet = viser(e);
            if (objet !== null && e.delta <= TOLERANCE_CLIC) onChoisir(cles[objet]);
          }}
          onPointerMove={(e) => {
            const objet = viser(e);
            const { offsetX: x, offsetY: y, buttons } = e.nativeEvent;
            setSurvol(objet === null || buttons > 0 ? null : { objet, x, y });
          }}
          onPointerOut={() => setSurvol(null)}
        >
          {scene.lots
            .filter((lot) => !lot.decor)
            .map((lot) => (
              <Exemplaires key={lot.geometrie.uuid} lot={lot} teintes={teintes} />
            ))}
          <Prises scene={scene} />
        </group>
        {scene.lots
          .filter((lot) => lot.decor)
          .map((lot) => (
            <Exemplaires key={lot.geometrie.uuid} lot={lot} teintes={teintes} />
          ))}
        <Reperes scene={scene} selection={selection} couleurs={couleurs} />
      </Canvas>
      {survol && (
        <span
          aria-hidden
          style={{ left: survol.x, top: survol.y }}
          className="pointer-events-none absolute -translate-x-1/2 -translate-y-[calc(100%+0.75rem)] whitespace-nowrap rounded-lg bg-inverse px-2 py-1 text-xs font-medium text-inverse-on"
        >
          {scene.objets[survol.objet].nom}
        </span>
      )}
      <Button
        variant="ghost"
        className="!absolute bottom-3 right-3 !bg-surface"
        onClick={() => recadrer.current()}
      >
        Recadrer
      </Button>
    </div>
  );
}

// --- Couleurs --------------------------------------------------------------

interface Couleurs {
  vives: Record<EtatPiece, Color>;
  /** Vers le fond : le reste de la structure s'efface derrière la sélection. */
  pales: Record<EtatPiece, Color>;
  trait: string;
  fond: string;
}

function suivreTheme(changer: () => void) {
  const veille = new MutationObserver(changer);
  veille.observe(document.documentElement, { attributeFilter: ["data-theme"] });
  return () => veille.disconnect();
}

/** Les couleurs de theme.css, relues quand le thème change. */
function useCouleurs(): Couleurs {
  const theme = useSyncExternalStore(
    suivreTheme,
    () => document.documentElement.dataset.theme ?? "sombre",
  );
  return useMemo(() => {
    const style = getComputedStyle(document.documentElement);
    const lire = (variable: string) => style.getPropertyValue(variable).trim();
    const fond = new Color(lire("--surface"));
    // En sRVB, comme l'œil : dans l'espace linéaire de three, le clair mange les teintes.
    const meler = (variable: string, effacement: number) => {
      const [a, b] = [new Color(lire(variable)), fond].map((c) =>
        c.getRGB({ r: 0, g: 0, b: 0 }, SRGBColorSpace),
      );
      const canal = (c: "r" | "g" | "b") => a[c] + (b[c] - a[c]) * effacement;
      return new Color().setRGB(canal("r"), canal("g"), canal("b"), SRGBColorSpace);
    };
    const chacun = (effacement: number) =>
      Object.fromEntries(
        Object.entries(ETATS).map(([etat, { variable }]) => [etat, meler(variable, effacement)]),
      ) as Record<EtatPiece, Color>;
    return { vives: chacun(0), pales: chacun(0.35), trait: lire("--fg"), fond: lire("--surface") };
    // `theme` ne sert pas au calcul, mais c'est lui qui change ce que `lire` renvoie.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [theme]);
}

// --- Contenu ---------------------------------------------------------------

function Exemplaires({ lot, teintes }: { lot: Lot; teintes: Color[] }) {
  const mesh = useRef<InstancedMesh>(null);
  const invalidate = useThree((s) => s.invalidate);
  useLayoutEffect(() => {
    lot.matrices.forEach((m, i) => mesh.current!.setMatrixAt(i, m));
    mesh.current!.instanceMatrix.needsUpdate = true;
    mesh.current!.computeBoundingSphere();
  }, [lot]);
  useLayoutEffect(() => {
    lot.objets.forEach((objet, i) => mesh.current!.setColorAt(i, teintes[objet]));
    mesh.current!.instanceColor!.needsUpdate = true;
    invalidate();
  }, [lot, teintes, invalidate]);
  return (
    <instancedMesh
      ref={mesh}
      args={[lot.geometrie, undefined, lot.objets.length]}
      userData={{ objets: lot.objets }}
      renderOrder={lot.decor ? 1 : 0}
    >
      {/* Deux faces : une pièce en miroir les a retournées, et un écran n'en a qu'une. */}
      <meshLambertMaterial
        flatShading
        side={DoubleSide}
        transparent={lot.decor}
        opacity={lot.decor ? 0.45 : 1}
        depthWrite={!lot.decor}
      />
    </instancedMesh>
  );
}

/** Une boîte par pièce, jamais dessinée : elle donne prise au pointeur. */
function Prises({ scene }: { scene: ScenePlan }) {
  const mesh = useMemo(() => {
    const [matrices, objets]: [Matrix4[], number[]] = [[], []];
    for (const lot of scene.lots) {
      if (lot.decor) continue;
      const boite = lot.geometrie.boundingBox!;
      const taille = boite.getSize(new Vector3());
      const centre = boite.getCenter(new Vector3());
      const locale = new Matrix4().makeScale(taille.x, taille.y, taille.z).setPosition(centre);
      lot.matrices.forEach((m, i) => {
        matrices.push(m.clone().multiply(locale));
        objets.push(lot.objets[i]);
      });
    }
    const m = new InstancedMesh(
      new BoxGeometry(),
      new MeshBasicMaterial({ side: DoubleSide }),
      matrices.length,
    );
    matrices.forEach((matrice, i) => m.setMatrixAt(i, matrice));
    m.visible = false;
    m.userData = { objets, prise: true };
    return m;
  }, [scene]);
  return <primitive object={mesh} />;
}

/** Ce qui dit la sélection sans la couleur : une boîte au trait autour de chaque pièce, et un
 *  repère au-dessus, de taille fixe, visible à travers le reste. */
function Reperes({
  scene,
  selection,
  couleurs,
}: {
  scene: ScenePlan;
  selection: number[];
  couleurs: Couleurs;
}) {
  const [traits, pointes] = useMemo(() => {
    const [a, b]: [number[], number[]] = [[], []];
    for (const i of selection) {
      const { min, max } = scene.boites[i];
      b.push((min.x + max.x) / 2, max.y, (min.z + max.z) / 2);
    }
    // Une pièce d'un seul morceau a une boîte tournée avec elle ; sinon, celle de l'ensemble.
    const morceaux = new Map<number, Vector3[][]>(selection.map((i) => [i, []]));
    for (const lot of scene.lots) {
      const boite = lot.geometrie.boundingBox!;
      lot.objets.forEach((objet, i) => {
        morceaux.get(objet)?.push(aretes(boite).map((v) => v.applyMatrix4(lot.matrices[i])));
      });
    }
    for (const [i, boites] of morceaux) {
      for (const v of boites.length === 1 ? boites[0] : aretes(scene.boites[i])) a.push(...v);
    }
    return [a, b].map((coordonnees) => {
      const g = new BufferGeometry();
      g.setAttribute("position", new Float32BufferAttribute(coordonnees, 3));
      return g;
    });
  }, [scene, selection]);
  useEffect(
    () => () => {
      traits.dispose();
      pointes.dispose();
    },
    [traits, pointes],
  );
  const image = useMemo(() => dessinerRepere(couleurs), [couleurs]);
  useEffect(() => () => image.dispose(), [image]);
  if (selection.length === 0) return null;
  return (
    <>
      <lineSegments geometry={traits} renderOrder={2} frustumCulled={false}>
        <lineBasicMaterial color={couleurs.trait} depthTest={false} transparent />
      </lineSegments>
      <points geometry={pointes} renderOrder={3} frustumCulled={false}>
        <pointsMaterial
          key={image.uuid}
          map={image}
          size={44}
          sizeAttenuation={false}
          depthTest={false}
          transparent
        />
      </points>
    </>
  );
}

/** Les douze arêtes d'une boîte, deux points chacune. */
function aretes({ min, max }: Box3): Vector3[] {
  const coin = (i: number) =>
    new Vector3(i & 1 ? max.x : min.x, i & 2 ? max.y : min.y, i & 4 ? max.z : min.z);
  return [0, 1, 2, 3, 4, 5, 6, 7].flatMap((i) =>
    [1, 2, 4].filter((axe) => !(i & axe)).flatMap((axe) => [coin(i), coin(i | axe)]),
  );
}

/** Une pointe vers le bas, posée au centre de l'image. */
function dessinerRepere({ trait, fond }: Couleurs): CanvasTexture {
  const toile = document.createElement("canvas");
  toile.width = toile.height = 128;
  const c = toile.getContext("2d")!;
  c.beginPath();
  c.moveTo(64, 60);
  c.lineTo(38, 14);
  c.lineTo(90, 14);
  c.closePath();
  c.lineJoin = "round";
  c.lineWidth = 12;
  c.strokeStyle = fond;
  c.stroke();
  c.fillStyle = trait;
  c.fill();
  const image = new CanvasTexture(toile);
  image.colorSpace = SRGBColorSpace;
  return image;
}

// --- Caméra ----------------------------------------------------------------

function Camera({
  scene,
  selection,
  recadrer,
  onPerdu,
}: {
  scene: ScenePlan;
  selection: number[];
  recadrer: { current: () => void };
  onPerdu: () => void;
}) {
  const camera = useThree((s) => s.camera) as PerspectiveCamera;
  const toile = useThree((s) => s.gl.domElement);
  const invalidate = useThree((s) => s.invalidate);
  const taille = useThree((s) => s.size);
  const commandes = useRef<OrbitControls | null>(null);
  // Tant que personne n'a touché à la vue, elle suit la taille de la fenêtre.
  const bouge = useRef(false);

  const cadrerTout = useCallback(() => {
    const c = commandes.current;
    if (!c || scene.boites.length === 0) return;
    const champ = 2 * Math.atan(Math.tan((camera.fov * Math.PI) / 360) * MARGE);
    const { position, cible } = cadrer(
      coinsACadrer(scene),
      DIRECTION,
      champ,
      taille.width / taille.height,
    );
    camera.position.copy(position);
    c.target.copy(cible);
    c.update();
    bouge.current = false;
    invalidate();
  }, [scene, camera, taille, invalidate]);

  useEffect(() => {
    const c = new OrbitControls(camera, toile);
    c.enableDamping = false;
    c.zoomToCursor = true;
    c.minDistance = 0.5;
    c.maxDistance = 500;
    c.addEventListener("change", () => invalidate());
    c.addEventListener("start", () => (bouge.current = true));
    commandes.current = c;
    return () => c.dispose();
  }, [camera, toile, invalidate]);

  useEffect(() => {
    recadrer.current = cadrerTout;
    if (!bouge.current) cadrerTout();
  }, [cadrerTout, recadrer]);

  // Une sélection toute entière hors de l'image ne montrerait rien : on reprend du recul.
  useEffect(() => {
    if (selection.length === 0) return;
    camera.updateMatrixWorld();
    const visible = selection.some((i) => {
      const p = scene.boites[i].getCenter(new Vector3()).project(camera);
      return Math.abs(p.x) < 1 && Math.abs(p.y) < 1 && Math.abs(p.z) < 1;
    });
    if (!visible) cadrerTout();
    // À la sélection seulement : ensuite, chacun regarde où il veut.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selection]);

  useEffect(() => {
    toile.addEventListener("webglcontextlost", onPerdu);
    return () => toile.removeEventListener("webglcontextlost", onPerdu);
  }, [toile, onPerdu]);
  return null;
}
