import { ArrowRight } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { Botao, Estado, type TomEstado } from "@/components/via";
import ChannelsSettings from "@/components/settings/ChannelsSettings";
import { s } from "@/components/settings/canais/estilos";
import { useAuth } from "@/hooks/useAuth";
import { useChannelStatus } from "@/hooks/useChannelStatus";
import { caminhoDoGuia, textosDaPendencia, type EstadoDoCanal, type StatusDoCanal } from "@/lib/channelStatus";

const TOM: Record<EstadoDoCanal, TomEstado> = {
  conectado: "sucesso",
  aguardando_pareamento: "atencao",
  nao_conectado: "neutro",
};

/** O tom do topo: o celular que desconectou é erro; o resto do que falta é atenção. */
function tomDoTopo(canal: StatusDoCanal): TomEstado {
  if (canal.pendencia?.tipo === "evolution_caiu") return "erro";
  if (canal.pendencia) return "atencao";
  return TOM[canal.estado];
}

/** Sem pendência explicada, o próximo passo genérico (nenhum canal, ou um jeito que a tela não sabe dizer). */
const PROXIMO_PASSO: Partial<Record<EstadoDoCanal, string>> = {
  aguardando_pareamento: "Abra a conta abaixo, em Contas conectadas, e termine a conexão.",
  nao_conectado: "Até conectar, a atendente não recebe nem responde mensagens.",
};

/**
 * Configurações > Canais. Era o cartão "Canais de atendimento" de Integrações:
 * ganhou item próprio, na seção Atendimento, sem o cartão recolhível. Fica a
 * linha de estado (o mesmo status do cartão) e a configuração dos canais.
 * O link antigo (`/settings/integrations?integration=channels`) redireciona para cá.
 *
 * Desde 26/11/2026 a linha de estado diz o que falta em cada jeito de conectar
 * (o webhook na Meta, o QR Code, o celular que desconectou, o canal da Zernio, o
 * login que a Zernio pediu de novo) e mostra o botão que abre o guia no passo certo.
 */
export default function CanaisSettings() {
  const { isAdmin } = useAuth();
  const navigate = useNavigate();
  const canal = useChannelStatus({ comLoginDaZernio: isAdmin });
  const textos = canal.pendencia ? textosDaPendencia(canal.pendencia) : null;
  const proximoPasso = textos ? canal.detalhe : PROXIMO_PASSO[canal.estado];
  // O botão do topo é o do que falta. Sem nenhum canal, a ação é a da lista vazia
  // ("Conectar o primeiro canal"), para a tela ter uma ação navy só.
  // Com a Zernio salva e nenhuma conta, a lista vazia já traz "Conectar um canal".
  const acao = textos && canal.pendencia?.tipo !== "zernio_sem_canal" ? textos.acao : null;
  return (
    <div className={s.pilha} data-testid="settings-canais">
      <div className="grid gap-1" data-testid="canais-estado">
        <Estado tom={tomDoTopo(canal)} rotulo={canal.label} />
        {proximoPasso ? <p className={s.nota}>{proximoPasso}</p> : null}
        {acao && isAdmin ? (
          <div className="mt-2">
            <Botao
              iconeDepois={<ArrowRight size={18} strokeWidth={2} />}
              onClick={() => navigate(caminhoDoGuia(canal.pendencia))}
              data-testid="canais-resolver"
            >
              {acao}
            </Botao>
          </div>
        ) : null}
        {textos && !isAdmin ? <p className={s.nota}>Peça a um admin da conta para terminar a conexão.</p> : null}
      </div>
      {/* Desligar é por número, na linha de cada conta (ChannelAccountsPanel). */}
      <ChannelsSettings />
    </div>
  );
}
