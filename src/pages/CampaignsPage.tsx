import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { ArrowRight, Ban, CalendarClock, CircleX, Plus, Send } from "lucide-react";
import {
  Aviso, Botao, BotaoLink, CartaoTopo, Esqueleto, Estado, EstadoVazio, Segmentado, Tabela,
  type ColunaDaTabela, type TomEstado,
} from "@/components/via";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { MenuDaLinha } from "@/components/listas/MenuDaLinha";
import { Confirmar } from "@/components/settings/Confirmar";
import { CampaignFormDialog } from "@/components/campaigns/CampaignFormDialog";
import { TemplatesTab } from "@/components/campaigns/TemplatesTab";
import { ICONE_MENU, s } from "@/components/campaigns/estilos";
import { channelMeta } from "@/components/whatsapp/ChannelBadge";
import { PROVIDER_LABEL, type CampaignProvider } from "@/lib/campaign-channels";
import { useWhatsAppSetup } from "@/hooks/useWhatsAppConfig";
import {
  CAMPAIGN_STATUS_LABEL, useCampaigns, useCancelCampaign, useSendCampaign, type Campaign,
} from "@/hooks/useCampaigns";
import { useResultadoNaLista, type Salvo } from "@/hooks/useResultadoNaLista";
import { quandoComHora } from "@/lib/format";

type Parte = "campaigns" | "templates";

/** As partes, com o valor de `?tab=` de hoje (a IA › Abordagem ativa e o envio de modelo levam aos modelos). */
const PARTES = [
  { valor: "campaigns", rotulo: "Campanhas", testId: "campanhas-parte-campanhas" },
  { valor: "templates", rotulo: "Modelos", testId: "campanhas-parte-modelos" },
] as const;

/** O estado da campanha: o texto diz, o ícone e a cor reforçam. */
const ESTADO: Record<string, { tom: TomEstado; icone?: JSX.Element }> = {
  draft: { tom: "neutro" },
  scheduled: { tom: "neutro", icone: <CalendarClock size={16} strokeWidth={2} /> },
  sending: { tom: "andamento" },
  paused: { tom: "atencao" },
  completed: { tom: "sucesso" },
  cancelled: { tom: "neutro", icone: <CircleX size={16} strokeWidth={2} /> },
};

function EstadoDaCampanha({ status }: { status: string }) {
  const e = ESTADO[status] ?? { tom: "neutro" as const };
  return <Estado tom={e.tom} icone={e.icone} rotulo={CAMPAIGN_STATUS_LABEL[status] ?? status} />;
}

const podeDisparar = (c: Campaign) => c.status === "draft" || c.status === "scheduled";
const chaveDaCampanha = (c: Campaign) => c.id;
const destinatarios = (n: number) => (n === 1 ? "1 destinatário" : `${n.toLocaleString("pt-BR")} destinatários`);
const mensagemDoErro = (e: unknown) => (e instanceof Error && e.message ? e.message : "Tente de novo em instantes.");

/** A lista não tem filtro: a campanha criada só fica fora se a consulta não a trouxe. */
function avisoDaCampanha() {
  return "Campanha criada.";
}

export default function CampaignsPage() {
  const [params, setParams] = useSearchParams();
  const parte: Parte = params.get("tab") === "templates" ? "templates" : "campaigns";
  const trocarParte = (valor: Parte) => {
    const proximos = new URLSearchParams(params);
    if (valor === "templates") proximos.set("tab", "templates");
    else proximos.delete("tab");
    setParams(proximos, { replace: true });
  };

  const { data: setup, isLoading: loadingSetup, error: erroDoCanal, refetch: lerCanalDeNovo } = useWhatsAppSetup();
  const { data: campaigns, isLoading, dataUpdatedAt, error: erroDaLista, refetch: lerListaDeNovo } = useCampaigns();
  const sendCampaign = useSendCampaign();
  const cancelCampaign = useCancelCampaign();
  const [formOpen, setFormOpen] = useState(false);
  const [disparando, setDisparando] = useState<Campaign | null>(null);
  const [cancelando, setCancelando] = useState<Campaign | null>(null);

  const lista = campaigns ?? [];
  // Depois de criar: a linha nova brilha e vem para a vista, sem aviso.
  const { marcar, destaque } = useResultadoNaLista({
    todos: campaigns,
    versao: dataUpdatedAt,
    visiveis: lista,
    chave: chaveDaCampanha,
    avisoSeEscondido: avisoDaCampanha,
  });

  // Campanhas dependem de ter um provedor oficial CONFIGURADO, não do provedor
  // "principal" da org. Uma org em Evolution para atendimento pode ter Zernio
  // conectado só para campanhas, e nesse caso a tela deve abrir.
  // Memorizado: a janela recomeça do passo 1 quando ele muda, e um objeto novo a cada
  // render (a lista recarregando, o destaque da linha) apagaria o que a pessoa digitou.
  const temMeta = !!setup?.meta;
  const temZernio = !!setup?.zernio;
  const activeProviders = useMemo(() => ({ meta: temMeta, zernio: temZernio }), [temMeta, temZernio]);
  const canRunCampaigns = activeProviders.meta || activeProviders.zernio;

  if (loadingSetup) {
    return (
      <div className={s.pilha} role="status">
        <span className="sr-only">Carregando as campanhas</span>
        <Esqueleto forma="bloco" altura={40} raio="item" />
        <Esqueleto forma="bloco" altura={160} raio="item" />
      </div>
    );
  }

  // Sem ler os canais não dá para saber se há provedor oficial: sem isso a falha virava o
  // bloqueio, que manda configurar um canal que pode já estar pronto.
  if (erroDoCanal && !setup) {
    return (
      <div data-testid="error-state">
        <Aviso
          tom="erro"
          titulo="Não foi possível carregar os canais"
          acao={
            <Botao variante="contorno" tamanho="compacto" onClick={() => lerCanalDeNovo()}>
              Tentar de novo
            </Botao>
          }
        >
          {mensagemDoErro(erroDoCanal)}
        </Aviso>
      </div>
    );
  }

  // Evolution (ou sem provedor): campanhas em massa bloqueadas. A saída é um link. Compacto
  // e sem o esboço das linhas: o bloqueio não pode parecer uma lista carregando.
  if (!canRunCampaigns) {
    return (
      <div data-testid="campaigns-blocked">
        <EstadoVazio
          compacto
          icone={<Ban size={20} strokeWidth={1.5} />}
          oQueFalta="Campanhas exigem um provedor oficial"
          porQueImporta="O envio em massa só é permitido pela plataforma oficial do WhatsApp. A Evolution API conecta um número comum, que pode ser bloqueado por spam. Por isso as campanhas ficam fora nesse modo."
          acao={
            <BotaoLink
              to="/settings/canais"
              variante="contorno"
              iconeDepois={<ArrowRight size={18} strokeWidth={1.5} />}
              data-testid="campaigns-blocked-link"
            >
              Configurar canais
            </BotaoLink>
          }
        />
      </div>
    );
  }

  // Sem aviso de sucesso: o estado da linha muda na lista. O erro avisa e mantém a janela aberta.
  const disparar = async () => {
    if (!disparando) return;
    try {
      await sendCampaign.mutateAsync(disparando.id);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível disparar a campanha.");
      throw error;
    }
  };

  const cancelar = async () => {
    if (!cancelando) return;
    try {
      await cancelCampaign.mutateAsync(cancelando.id);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível cancelar a campanha.");
      throw error;
    }
  };

  // A ação principal da linha fica à vista (no "..." ela se escondia): abre a mesma pergunta.
  const botaoDisparar = (c: Campaign) => (
    <Botao
      variante="contorno"
      tamanho="compacto"
      icone={<Send size={18} strokeWidth={1.5} />}
      onClick={() => setDisparando(c)}
      disabled={sendCampaign.isPending}
      aria-label={`Disparar a campanha ${c.name}`}
      data-testid="campanha-disparar"
    >
      Disparar
    </Botao>
  );

  const colunas: ColunaDaTabela<Campaign>[] = [
    {
      id: "nome",
      titulo: "Nome",
      celula: (c) => <span className={s.celulaTitulo}>{c.name}</span>,
    },
    {
      id: "canal",
      titulo: "Canal",
      celula: (c) => {
        const { label, Icon } = channelMeta(c.channel);
        return (
          <span className={s.celulaDupla}>
            <span className={s.canal}>
              <Icon size={16} strokeWidth={1.5} aria-hidden="true" />
              {label}
            </span>
            <span className={s.celulaApoio}>
              {PROVIDER_LABEL[c.provider as CampaignProvider] ?? c.provider}
            </span>
          </span>
        );
      },
    },
    { id: "estado", titulo: "Situação", celula: (c) => <EstadoDaCampanha status={c.status} /> },
    { id: "destinatarios", titulo: "Destinatários", numero: true, celula: (c) => c.total_recipients.toLocaleString("pt-BR") },
    { id: "enviadas", titulo: "Enviadas", numero: true, celula: (c) => c.sent_count.toLocaleString("pt-BR") },
    {
      id: "agendamento",
      titulo: "Envio",
      esconderAbaixoDe: 1280,
      celula: (c) => (c.scheduled_at ? quandoComHora(c.scheduled_at) : "Manual"),
    },
    {
      id: "disparar",
      titulo: "Disparar",
      tituloOculto: true,
      interativa: true,
      celula: (c) => (podeDisparar(c) ? botaoDisparar(c) : null),
    },
  ];

  const vazio = (
    <EstadoVazio
      forma="tabela"
      nivelTitulo={3}
      icone={<Send size={20} strokeWidth={1.5} />}
      oQueFalta="Nenhuma campanha ainda"
      porQueImporta="Uma campanha manda a mesma mensagem para muitos contatos de uma vez."
      acao={
        <Botao icone={<Plus size={18} strokeWidth={1.75} />} onClick={() => setFormOpen(true)}>
          Criar a primeira campanha
        </Botao>
      }
    />
  );

  return (
    <div className={s.pilha} data-testid="settings-campanhas">
      <Segmentado<Parte>
        rotulo="Partes das campanhas"
        opcoes={PARTES}
        valor={parte}
        aoMudar={trocarParte}
        className={s.seletor}
        testId="campanhas-partes"
      />

      {parte === "templates" ? (
        <TemplatesTab />
      ) : (
        <section className={s.secao} aria-labelledby="campanhas-lista-titulo" data-testid="campanhas-lista">
          {/* "Suas campanhas": o h1 da página e a opção do seletor já dizem "Campanhas". */}
          <CartaoTopo
            id="campanhas-lista-titulo"
            titulo="Suas campanhas"
            apoio="A mensagem só sai quando você dispara, ou no horário agendado."
            acao={
              <Botao
                tamanho="compacto"
                icone={<Plus size={18} strokeWidth={1.75} />}
                onClick={() => setFormOpen(true)}
                data-testid="campanha-nova"
              >
                Nova campanha
              </Botao>
            }
          />
          {erroDaLista && !campaigns ? (
            // Sem isso a falha virava "Nenhuma campanha ainda".
            <div data-testid="error-state">
              <Aviso
                tom="erro"
                titulo="Não foi possível carregar as campanhas"
                acao={
                  <Botao variante="contorno" tamanho="compacto" onClick={() => lerListaDeNovo()}>
                    Tentar de novo
                  </Botao>
                }
              >
                {mensagemDoErro(erroDaLista)}
              </Aviso>
            </div>
          ) : (
            <Tabela<Campaign>
              rotulo="Campanhas"
              linhas={lista}
              chave={chaveDaCampanha}
              colunas={colunas}
              carregando={isLoading}
              destaque={destaque}
              vazio={vazio}
              acoes={(c) =>
                podeDisparar(c) ? (
                  <MenuDaLinha rotulo={`Ações para ${c.name}`} testId="campanha-acoes">
                    <DropdownMenuItem onSelect={() => setCancelando(c)}>
                      <CircleX className={ICONE_MENU} strokeWidth={1.5} />
                      Cancelar campanha
                    </DropdownMenuItem>
                  </MenuDaLinha>
                ) : null
              }
              celular={{
                titulo: (c) => c.name,
                detalhe: (c) => `${channelMeta(c.channel).label} · ${destinatarios(c.total_recipients)}`,
                // No celular a situação e o "Disparar" ficam empilhados no lado do item.
                lado: (c) =>
                  podeDisparar(c) ? (
                    <span className={s.ladoDaLinha}>
                      <EstadoDaCampanha status={c.status} />
                      {botaoDisparar(c)}
                    </span>
                  ) : (
                    <EstadoDaCampanha status={c.status} />
                  ),
              }}
              atributosDaLinha={() => ({ "data-testid": "campanha-linha" })}
            />
          )}
        </section>
      )}

      <CampaignFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        activeProviders={activeProviders}
        aoSalvar={(salvo: Salvo) => marcar(salvo)}
      />

      <Confirmar
        aberto={!!disparando}
        titulo={disparando ? `Disparar a campanha ${disparando.name}?` : "Disparar a campanha?"}
        descricao={
          disparando
            ? `A mensagem sai agora para ${destinatarios(disparando.total_recipients)}. Depois do disparo, não dá para desfazer.`
            : null
        }
        acao="Disparar"
        aoConfirmar={disparar}
        aoFechar={() => setDisparando(null)}
        testId="campanha-disparar-confirmar"
      />

      <Confirmar
        aberto={!!cancelando}
        titulo={cancelando ? `Cancelar a campanha ${cancelando.name}?` : "Cancelar a campanha?"}
        descricao="Ela não será enviada, nem no horário agendado. Para mandar depois, crie outra campanha."
        acao="Cancelar campanha"
        aoConfirmar={cancelar}
        aoFechar={() => setCancelando(null)}
        testId="campanha-cancelar-confirmar"
      />
    </div>
  );
}
