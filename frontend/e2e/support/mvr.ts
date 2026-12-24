/** Petits plans MVR pour les tests : un zip sans compression, écrit à la main. */

function crc32(octets: Buffer): number {
  let crc = ~0;
  for (const o of octets) {
    crc ^= o;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return ~crc >>> 0;
}

function zip(nom: string, contenu: Buffer): Buffer {
  const n = Buffer.from(nom);
  const commun = Buffer.alloc(26);
  commun.writeUInt16LE(20, 0); // version
  commun.writeUInt32LE(crc32(contenu), 10);
  commun.writeUInt32LE(contenu.length, 14);
  commun.writeUInt32LE(contenu.length, 18);
  commun.writeUInt16LE(n.length, 22);
  const local = Buffer.concat([Buffer.from("PK\x03\x04"), commun, n, contenu]);
  const central = Buffer.concat([
    Buffer.from("PK\x01\x02"),
    Buffer.from([20, 0]),
    commun,
    Buffer.alloc(14), // attributs, puis position de l'entrée : 0
    n,
  ]);
  const fin = Buffer.alloc(22);
  fin.write("PK\x05\x06", "latin1");
  fin.writeUInt16LE(1, 8);
  fin.writeUInt16LE(1, 10);
  fin.writeUInt32LE(central.length, 12);
  fin.writeUInt32LE(local.length, 16);
  return Buffer.concat([local, central, fin]);
}

export interface ObjetMvr {
  balise: "Truss" | "Fixture" | "SceneObject";
  nom: string;
  uuid: string;
  x?: number;
}

export function fichierMvr(name: string, objets: ObjetMvr[]) {
  const xml = objets
    .map(
      (o) =>
        `<${o.balise} name="${o.nom}" uuid="${o.uuid}">` +
        `<Matrix>{1,0,0}{0,1,0}{0,0,1}{${o.x ?? 0},0,0}</Matrix></${o.balise}>`,
    )
    .join("");
  const scene =
    '<?xml version="1.0" encoding="UTF-8"?><GeneralSceneDescription verMajor="1" verMinor="5" ' +
    `provider="Vectorworks"><Scene><Layers><Layer name="Calque" uuid="L"><ChildList>${xml}` +
    "</ChildList></Layer></Layers></Scene></GeneralSceneDescription>";
  return {
    name,
    mimeType: "application/octet-stream",
    buffer: zip("GeneralSceneDescription.xml", Buffer.from(scene)),
  };
}
