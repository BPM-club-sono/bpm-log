import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { ArticleDetail } from "@/lib/types";

export function useArticle(id: number) {
  const [article, setArticle] = useState<ArticleDetail | null>(null);
  const [erreur, setErreur] = useState(false);
  useEffect(() => {
    api<ArticleDetail>(`/catalogue/articles/${id}`).then(setArticle, () => setErreur(true));
  }, [id]);
  return { article, erreur };
}
