import { useState, type ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";

let visite = 0;

/** Un routeur par test, chacun comme une nouvelle visite : rien n'est déjà déplié. */
export function VisiteNeuve({ children }: { children: ReactNode }) {
  const [key] = useState(() => `visite-${++visite}`);
  return (
    <MemoryRouter initialEntries={[{ pathname: "/", key }]}>
      {children}
    </MemoryRouter>
  );
}
