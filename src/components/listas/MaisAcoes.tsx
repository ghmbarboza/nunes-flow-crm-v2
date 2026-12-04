import type { ReactNode } from "react";
import { MoreHorizontal } from "lucide-react";
import { BotaoIcone } from "@/components/via";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

type Props = {
  /** O nome do botão para o leitor de tela: "Mais ações" (padrão), "Mais ações da conversa". */
  rotulo?: string;
  testId?: string;
  /** "compacto" ao lado de botões compactos (36 px), para a fila ter uma altura só. */
  tamanho?: "compacto" | "padrao";
  /** Os `DropdownMenuItem`: o que a tela faz além da ação principal. */
  children: ReactNode;
};

/**
 * O "Mais ações" do cabeçalho: importar, exportar e o que não é a ação principal.
 * Fica antes do botão principal, para o topo ter no máximo dois botões.
 */
export function MaisAcoes({ rotulo = "Mais ações", testId, tamanho = "padrao", children }: Props) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <BotaoIcone
          rotulo={rotulo}
          variante="contorno"
          tamanho={tamanho}
          semDica
          // O kit pede o ícone de 18 px no botão compacto e de 20 no padrão.
          icone={<MoreHorizontal size={tamanho === "compacto" ? 18 : 20} strokeWidth={1.5} />}
          data-testid={testId}
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" collisionPadding={8} className="w-60">
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
