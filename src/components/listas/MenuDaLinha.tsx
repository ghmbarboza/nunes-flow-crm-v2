import type { ReactNode, Ref } from "react";
import { MoreHorizontal } from "lucide-react";
import { BotaoIcone } from "@/components/via";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

type Props = {
  /** "Ações para Ana Souza": o leitor de tela diz de qual linha é o menu. */
  rotulo: string;
  testId?: string;
  /** O botão "...": para quem devolve o foco a ele depois (a confirmação que abriu embaixo da linha). */
  refDoBotao?: Ref<HTMLButtonElement>;
  /**
   * Quando o menu fecha, já sem prender o foco. Por padrão o foco volta ao "...";
   * `evento.preventDefault()` deixa o foco com quem chamou. É aqui que se abre o
   * que a escolha pede (a confirmação embaixo da linha): com o menu aberto, o foco
   * fica preso nele, e um `focus()` de fora não pega. A escolha (`onSelect`) só marca.
   */
  aoFecharFoco?: (evento: Event) => void;
  /** Os `DropdownMenuItem` da linha (editar, excluir e o que mais ela fizer). */
  children: ReactNode;
};

/** O "..." de uma linha de lista. Fica na coluna de ações da `Tabela` ou no fim do item. */
export function MenuDaLinha({ rotulo, testId, refDoBotao, aoFecharFoco, children }: Props) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <BotaoIcone
          ref={refDoBotao}
          rotulo={rotulo}
          variante="discreto"
          tamanho="compacto"
          semDica
          icone={<MoreHorizontal size={18} strokeWidth={1.5} />}
          data-testid={testId}
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" collisionPadding={8} className="min-w-44" onCloseAutoFocus={aoFecharFoco}>
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
