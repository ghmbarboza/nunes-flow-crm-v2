import { useEffect, useRef } from "react";
import { Crosshair } from "lucide-react";
import { Botao } from "@/components/via";
import { useSidebar } from "@/components/ui/sidebar";
import { useAuth } from "@/hooks/useAuth";
import { useConversations } from "@/hooks/useConversations";
import { ehPendente } from "@/hooks/useModoFoco";

/**
 * O Modo foco, no cabeçalho das Conversas: um botão de alternância (aria-pressed),
 * com o mesmo rótulo ligado ou desligado. Ligado, ganha o fundo ciano claro.
 *
 * O badge conta as conversas PENDENTES do agente (assumidas + não lidas) e
 * aparece nos dois modos: é justamente o convite para focar. O menu lateral
 * recolhe junto com o modo e volta ao desligar; o efeito reage à mudança do
 * estado (inclusive o restaurado do localStorage no mount).
 */
export function ModoFocoToggle({
  ativo,
  onChange,
}: {
  ativo: boolean;
  onChange: (ativo: boolean) => void;
}) {
  const { user } = useAuth();
  const { data: conversations } = useConversations();
  const { setOpen } = useSidebar();

  const pendentes = (conversations ?? []).filter(
    (c) => c.assigned_to === user?.id && ehPendente(c),
  ).length;

  // Recolhe ao ENTRAR no foco (inclusive quando o mount restaura do
  // localStorage) e reabre só ao SAIR dele. Chegar à página em modo normal não
  // toca no sidebar: se o usuário o recolheu por conta própria, fica assim.
  const anterior = useRef(false);
  useEffect(() => {
    if (ativo) setOpen(false);
    else if (anterior.current) setOpen(true);
    anterior.current = ativo;
  }, [ativo, setOpen]);

  // A casca fica montada entre as telas: saindo do atendimento em modo foco, o menu
  // volta aberto nas outras telas (o foco é só daqui).
  const ativoAgora = useRef(ativo);
  ativoAgora.current = ativo;
  const setOpenRef = useRef(setOpen);
  setOpenRef.current = setOpen;
  useEffect(
    () => () => {
      if (ativoAgora.current) setOpenRef.current(true);
    },
    [],
  );

  return (
    <Botao
      variante={ativo ? "suave" : "contorno"}
      icone={<Crosshair size={18} strokeWidth={1.75} />}
      aria-pressed={ativo}
      onClick={() => onChange(!ativo)}
      data-testid="modo-foco-toggle"
    >
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
        Modo foco
        {pendentes > 0 && (
          <span
            className="inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-xs font-semibold text-white"
            style={{ background: "var(--via-navy)" }}
            data-testid="modo-foco-badge"
          >
            {pendentes > 9 ? "9+" : pendentes}
            <span className="sr-only">{pendentes === 1 ? " pendente" : " pendentes"}</span>
          </span>
        )}
      </span>
    </Botao>
  );
}
