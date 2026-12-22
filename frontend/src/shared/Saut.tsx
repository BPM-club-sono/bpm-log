import { useLayoutEffect, useRef, type ReactNode } from "react";
import { animer } from "@/lib/mouvement";

/** Marque un changement de valeur, jamais l'affichage initial. Nombre : arrive du bas s'il
 *  monte, du haut s'il baisse. Texte (état) : petit rebond d'échelle. */
export function Saut({
  valeur,
  className = "",
  children,
}: {
  valeur: number | string;
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const avant = useRef(valeur);
  useLayoutEffect(() => {
    const a = avant.current;
    avant.current = valeur;
    if (a === valeur) return;
    const depart =
      typeof valeur === "number" ? `translateY(${valeur > Number(a) ? 6 : -6}px)` : "scale(0.7)";
    animer(ref.current, { transform: depart }, 120);
  }, [valeur]);
  return (
    <span ref={ref} className={`inline-block ${className}`}>
      {children}
    </span>
  );
}
