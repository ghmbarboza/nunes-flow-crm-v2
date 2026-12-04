import type { ReactNode } from "react";

/**
 * A moldura das telas internas (menu, topo, dock) agora é a rota de layout
 * `CascaLayout` (src/components/casca), que fica montada entre uma tela e
 * outra. As telas continuam se embrulhando aqui por compatibilidade; o
 * componente só repassa o conteúdo.
 */
export function AppShell({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
