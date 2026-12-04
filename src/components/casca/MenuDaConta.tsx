import type { ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { Compass, LogOut } from "lucide-react";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAuth } from "@/hooks/useAuth";
import { useTour } from "./tour/TourProvider";

type Props = {
  /** O gatilho: um botão (a conta no pé do menu, ou o avatar no topo do celular). */
  children: ReactNode;
  lado: "top" | "right" | "bottom";
  alinhamento: "start" | "end";
  /** O nome e o papel no alto do menu, quando o gatilho mostra só o avatar. */
  cabecalho?: { nome: string; meta: string };
  /** O começo dos test ids: "menu" (menu lateral) ou "topo" (celular). */
  prefixo: "menu" | "topo";
};

const ITEM = "min-h-[38px] cursor-pointer gap-2.5 rounded-lg px-2.5 text-[color:var(--via-tinta)]";

/**
 * O menu da conta: "Ver o tour de novo" (para quem já viu) e "Sair". Abre numa camada
 * por cima de tudo (o menu lateral recorta o que passa da borda dele, e no trilho
 * recolhido o menu não caberia), com o teclado, o Esc e o clique fora do Radix.
 */
export function MenuDaConta({ children, lado, alinhamento, cabecalho, prefixo }: Props) {
  const { signOut } = useAuth();
  const { visto, iniciar } = useTour();
  const navigate = useNavigate();

  const sair = async () => {
    try {
      await signOut();
    } finally {
      navigate("/auth", { replace: true });
    }
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <DropdownMenuContent
        side={lado}
        align={alinhamento}
        sideOffset={8}
        className="min-w-[13.5rem] rounded-xl border-[color:var(--via-linha)] p-1.5 shadow-[var(--via-sombra-flutuante)]"
        data-testid={prefixo === "menu" ? "menu-conta-opcoes" : "topo-conta-menu"}
        // Com o tour aberto, o Esc fecha só este menu: o tour escuta o Esc no documento.
        onEscapeKeyDown={(e) => e.stopPropagation()}
      >
        {cabecalho ? (
          <>
            <DropdownMenuLabel className="px-2.5 py-1.5 font-normal">
              <span className="block truncate text-sm font-semibold text-[color:var(--via-tinta)]">{cabecalho.nome}</span>
              <span className="block truncate text-xs text-[color:var(--via-tinta-3)]">{cabecalho.meta}</span>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
          </>
        ) : null}
        {visto ? (
          <DropdownMenuItem className={ITEM} onSelect={() => iniciar()} data-testid={`${prefixo}-tour`}>
            <Compass size={17} strokeWidth={1.5} aria-hidden="true" />
            Ver o tour de novo
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem className={ITEM} onSelect={() => void sair()} data-testid={`${prefixo}-sair`}>
          <LogOut size={17} strokeWidth={1.5} aria-hidden="true" />
          Sair
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
