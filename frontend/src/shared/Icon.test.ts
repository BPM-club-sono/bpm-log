import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function fichiers(dossier: string): string[] {
  return readdirSync(dossier, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? fichiers(join(dossier, e.name)) : [join(dossier, e.name)],
  );
}

describe("police d'icônes embarquée", () => {
  it("contient toutes les icônes utilisées (sinon : icones.txt puis scripts/icones.py)", () => {
    const embarquees = new Set(readFileSync("src/fonts/icones.txt", "utf8").split(/\s+/));
    const utilisees = new Set<string>();
    for (const f of fichiers("src").filter((f) => /\.tsx?$/.test(f) && !f.includes(".test."))) {
      const code = readFileSync(f, "utf8");
      for (const m of code.matchAll(/<Icon\b[^>]*?\bname=(?:"([a-z0-9_]+)"|\{([^}]*)\})/g)) {
        if (m[1]) utilisees.add(m[1]);
        else for (const s of m[2].matchAll(/[?:]\s*"([a-z0-9_]+)"/g)) utilisees.add(s[1]);
      }
      for (const m of code.matchAll(/\bicon(?::\s*|=)"([a-z0-9_]+)"/g)) utilisees.add(m[1]);
    }
    expect(utilisees.size).toBeGreaterThan(40);
    expect([...utilisees].filter((i) => !embarquees.has(i))).toEqual([]);
  });
});
