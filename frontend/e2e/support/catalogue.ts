import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { DB_NAME, REPO_ROOT } from "./env";

/** Python du backend, comme dans start-api.sh : un worktree emprunte le venv principal. */
function python(): string {
  if (process.env.E2E_PYTHON) return process.env.E2E_PYTHON;
  const principal = execFileSync("git", ["worktree", "list", "--porcelain"], { cwd: REPO_ROOT })
    .toString()
    .split("\n")[0]
    .replace("worktree ", "");
  const venv = [REPO_ROOT, principal]
    .map((racine) => join(racine, ".venv/bin/python"))
    .find(existsSync);
  return venv ?? "python3";
}

const SCRIPT = `
import asyncio, json, sys
import asyncpg

async def main(pg, base, fournisseur, article):
    a = json.loads(article)
    conn = await asyncpg.connect(f"{pg}/{base}")
    try:
        ident = await conn.fetchval(
            "INSERT INTO articles_fournisseur (fournisseur_id, ref_externe, url, nom, marque,"
            " description, poids) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id",
            int(fournisseur), a["ref"], a["url"], a["nom"], a["marque"], a["description"], 6.5,
        )
        for code, libelle in a["declinaisons"]:
            await conn.execute(
                "INSERT INTO declinaisons_article (article_id, code, libelle) VALUES ($1, $2, $3)",
                ident, code, libelle,
            )
    finally:
        await conn.close()

asyncio.run(main(*sys.argv[1:]))
`;

export interface ArticleFactice {
  ref: string;
  url: string;
  nom: string;
  marque: string;
  description: string;
  declinaisons: [string, string][];
}

/** Ce que la mise à jour aurait lu : posé en base, la suite ne sortant jamais sur internet. */
export function insererArticle(fournisseurId: number, article: ArticleFactice): void {
  execFileSync(python(), [
    "-c",
    SCRIPT,
    process.env.E2E_PG ?? "postgresql://bpm:bpm@localhost:5432",
    DB_NAME,
    String(fournisseurId),
    JSON.stringify(article),
  ]);
}
