import { useCallback, useEffect, useState } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { useAuth } from "@/hooks/useAuth";
import { Marca } from "@/components/Marca";
import { useTrocaSuave } from "@/components/setup/telas/Painel";
import {
  useCorrigirReceita, useGerarReceita, useLerDocumentacao, useTestarReceita, type DocumentoStudio,
} from "@/hooks/useStudioIntegracao";
import { useSaveWebhookEndpoint } from "@/hooks/useWebhooks";
import { useOrgId } from "@/hooks/useOrgId";
import { ligarFerramentaAoDestino } from "@/lib/ferramentaExterna";
import { ESTADO_INICIAL, estadoDaBusca, guardarRascunho, lerRascunho, limparRascunho, type EstadoStudio } from "@/components/integracoes/studio/estado";
import { TrilhaStudio } from "@/components/integracoes/studio/TrilhaStudio";
import { EtapaFerramenta } from "@/components/integracoes/studio/EtapaFerramenta";
import { EtapaDocumentacao } from "@/components/integracoes/studio/EtapaDocumentacao";
import { EtapaReceita } from "@/components/integracoes/studio/EtapaReceita";
import { EtapaSegredos } from "@/components/integracoes/studio/EtapaSegredos";
import { EtapaTeste } from "@/components/integracoes/studio/EtapaTeste";
import { EtapaPronto } from "@/components/integracoes/studio/EtapaPronto";

const WEBHOOKS = "/settings/integrations?integration=webhooks";

/**
 * /integracoes/implementacao — a Implementação (no código, o Studio de
 * integração; /integracoes/studio leva para cá), em tela cheia como o
 * onboarding: a pessoa diz a ferramenta e o que deve acontecer, entrega a
 * documentação, e o agente escreve a receita (RECEITAS.md). Ela confere em
 * português, guarda os segredos no Vault, testa de verdade e ativa.
 *
 * O destino (webhook_endpoints, formato receita) nasce desativado na hora do
 * teste e só liga no fim; o rascunho vive na aba (sessionStorage) para um
 * recarregar não perder a documentação colada. Só admin configura.
 */
export default function StudioIntegracaoPage() {
  const { isAdmin } = useAuth();
  const orgId = useOrgId();
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  // `?ferramenta=`, `?objetivo=` e `?ferramenta_id=` (o convite do canto) preenchem
  // a 1ª etapa na primeira renderização; depois a busca sai do endereço, e um
  // recarregar segue pelo rascunho.
  const [estado, setEstado] = useState<EstadoStudio>(() => {
    const rascunho = lerRascunho();
    return estadoDaBusca(search, rascunho) ?? rascunho ?? ESTADO_INICIAL;
  });
  useEffect(() => {
    const params = new URLSearchParams(search);
    if (params.has("ferramenta") || params.has("objetivo") || params.has("ferramenta_id")) navigate(pathname, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const { atual: etapaVisivel, saindo } = useTrocaSuave(estado.etapa);

  const lerDocs = useLerDocumentacao();
  const gerar = useGerarReceita();
  const corrigir = useCorrigirReceita();
  const testar = useTestarReceita();
  const salvarDestino = useSaveWebhookEndpoint();

  useEffect(() => { guardarRascunho(estado); }, [estado]);

  const mudar = useCallback((campos: Partial<EstadoStudio>) => setEstado((e) => ({ ...e, ...campos })), []);

  if (!isAdmin) return <Navigate to="/settings" replace />;

  const pedido = () => ({
    ferramenta: estado.ferramenta.trim(),
    objetivo: estado.objetivo.trim(),
    eventos: estado.eventos,
    documentos: estado.documentos.map((d) => ({ nome: d.nome, texto: d.texto })),
  });

  /** Lê as URLs pendentes e pede a receita; a geração substitui qualquer receita anterior. */
  const escreverReceita = async (urls: string[]) => {
    let documentos: DocumentoStudio[] = estado.documentos;
    try {
      if (urls.length > 0) {
        const r = await lerDocs.mutateAsync(urls);
        for (const e of r.erros) toast.error(`${e.url}: ${e.erro}`);
        documentos = [...documentos, ...r.documentos.map((d) => ({ ...d, origem: "url" as const }))];
        mudar({ documentos });
        if (documentos.length === 0) return;
      }
      const r = await gerar.mutateAsync({ ...pedido(), documentos: documentos.map((d) => ({ nome: d.nome, texto: d.texto })) });
      mudar({
        geracao: { cabe: r.cabe, motivo: r.motivo, analise: r.analise, revisao: r.revisao },
        receita: r.cabe ? r.receita : null,
        previa: r.previa,
        segredosSalvos: [],
        endpointId: null,
        teste: null,
        correcao: null,
        correcoes: 0,
        etapa: "receita",
      });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "O agente não conseguiu escrever a receita.");
    }
  };

  const depoisDaReceita = () => {
    const segredos = estado.geracao?.analise.segredos ?? [];
    mudar({ etapa: segredos.length > 0 ? "segredos" : "teste" });
  };

  /** Grava o destino (desativado) se ainda não existe, e roda o teste. */
  const rodarTeste = async () => {
    if (!estado.receita) return;
    try {
      let id = estado.endpointId;
      const eventos = Object.keys((estado.receita.eventos as Record<string, unknown>) ?? {});
      const salvo = await salvarDestino.mutateAsync({
        id: id ?? undefined,
        name: estado.ferramenta.trim() || "Integração",
        url: "",
        events: eventos,
        format: "receita",
        is_active: false,
        recipe: JSON.stringify(estado.receita),
      });
      id = salvo.id;
      mudar({ endpointId: id });
      const r = await testar.mutateAsync(id);
      // Cada teste zera a correção anterior: o trace novo é o que vale.
      mudar({ teste: r, correcao: null });
      if (r.ok) toast.success(`A ${estado.ferramenta} aceitou o teste.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "O teste falhou.");
    }
  };

  /** Depois de um teste que falhou: o agente lê o trace; se devolver receita, ela entra e o teste reabre. */
  const pedirCorrecao = async () => {
    if (!estado.receita || !estado.teste) return;
    try {
      const r = await corrigir.mutateAsync({ ...pedido(), receita: estado.receita, trace: estado.teste.trace, erro: estado.teste.erro });
      mudar({
        correcao: r,
        correcoes: estado.correcoes + 1,
        receita: r.receita ?? estado.receita,
        previa: r.previa ?? estado.previa,
      });
      if (r.receita) toast.info("Receita corrigida. Teste de novo para confirmar.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "O agente não conseguiu corrigir a receita.");
    }
  };

  const ativar = async () => {
    if (!estado.receita || !estado.endpointId) return;
    try {
      await salvarDestino.mutateAsync({
        id: estado.endpointId,
        name: estado.ferramenta.trim() || "Integração",
        url: "",
        events: Object.keys((estado.receita.eventos as Record<string, unknown>) ?? {}),
        format: "receita",
        is_active: true,
        recipe: JSON.stringify(estado.receita),
      });
      mudar({ ativa: true });
      limparRascunho();
      // A ferramenta da empresa fica conectada a este destino. Sem esperar: um erro
      // aqui nunca impede a ativação (vira aviso no console).
      void ligarFerramentaAoDestino(orgId, { id: estado.ferramentaId, nome: estado.ferramenta, endpointId: estado.endpointId });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível ativar a integração.");
    }
  };

  const recomecar = () => {
    limparRascunho();
    setEstado(ESTADO_INICIAL);
  };

  const analise = estado.geracao?.analise ?? { resumo: {}, segredos: [], teste_cria: "", suposicoes: [], perguntas: [] };

  return (
    <div className="via-conversa-fundo flex h-[100dvh] w-full flex-col" data-testid="studio-page">
      <h1 className="sr-only">Implementação</h1>
      <header className="via-fase-entrar flex items-center justify-between px-6 py-4 sm:px-8">
        <Marca testId="studio-marca" />
        <button
          type="button"
          onClick={() => navigate("/settings/integrations")}
          className="text-sm text-[var(--via-text-muted)] underline-offset-4 transition-colors hover:text-[var(--via-text-primary)] hover:underline"
          data-testid="studio-voltar"
        >
          Voltar para Integrações
        </button>
      </header>
      <div className="mx-auto flex min-h-0 w-full max-w-3xl flex-1 flex-col">
        <div className="via-setup-tela flex min-h-0 flex-1 flex-col">
          <div className="px-5 py-4 sm:px-6">
            <TrilhaStudio etapa={estado.etapa} />
          </div>
          <div className="via-scroll min-h-0 flex-1 overflow-y-auto px-5 sm:px-6">
            <div className="via-setup-entrar mx-auto w-full space-y-5 py-6 pb-[8vh]">
              <div key={etapaVisivel} className={saindo ? "via-vista-sair" : "via-vista-entrar"}>
                {etapaVisivel === "ferramenta" && (
                  <EtapaFerramenta
                    ferramenta={estado.ferramenta}
                    objetivo={estado.objetivo}
                    eventos={estado.eventos}
                    onMudar={mudar}
                    onContinuar={() => mudar({ etapa: "documentacao" })}
                  />
                )}
                {etapaVisivel === "documentacao" && (
                  <EtapaDocumentacao
                    ferramenta={estado.ferramenta}
                    documentos={estado.documentos}
                    lendo={lerDocs.isPending}
                    gerando={gerar.isPending}
                    onMudar={(documentos) => mudar({ documentos })}
                    onVoltar={() => mudar({ etapa: "ferramenta" })}
                    onGerar={(urls) => void escreverReceita(urls)}
                  />
                )}
                {etapaVisivel === "receita" && estado.geracao && (
                  <EtapaReceita
                    ferramenta={estado.ferramenta}
                    cabe={estado.geracao.cabe}
                    motivo={estado.geracao.motivo}
                    receita={estado.receita}
                    analise={analise}
                    revisao={estado.geracao.revisao}
                    onVoltar={() => mudar({ etapa: "documentacao" })}
                    onContinuar={depoisDaReceita}
                    onAbrirWebhooks={() => navigate(WEBHOOKS)}
                  />
                )}
                {etapaVisivel === "segredos" && (
                  <EtapaSegredos
                    ferramenta={estado.ferramenta}
                    segredos={analise.segredos}
                    salvos={estado.segredosSalvos}
                    onSalvo={(servico) => mudar({ segredosSalvos: Array.from(new Set([...estado.segredosSalvos, servico])) })}
                    onVoltar={() => mudar({ etapa: "receita" })}
                    onContinuar={() => mudar({ etapa: "teste" })}
                  />
                )}
                {etapaVisivel === "teste" && (
                  <EtapaTeste
                    ferramenta={estado.ferramenta}
                    analise={analise}
                    teste={estado.teste}
                    correcao={estado.correcao}
                    correcoes={estado.correcoes}
                    testando={testar.isPending}
                    corrigindo={corrigir.isPending}
                    salvando={salvarDestino.isPending}
                    onTestar={() => void rodarTeste()}
                    onCorrigir={() => void pedirCorrecao()}
                    onVoltarSegredos={() => mudar({ etapa: analise.segredos.length > 0 ? "segredos" : "receita" })}
                    onAbrirWebhooks={() => navigate(WEBHOOKS)}
                    onContinuar={() => mudar({ etapa: "pronto" })}
                  />
                )}
                {etapaVisivel === "pronto" && (
                  <EtapaPronto
                    ferramenta={estado.ferramenta}
                    eventos={Object.keys((estado.receita?.eventos as Record<string, unknown>) ?? {})}
                    ativa={estado.ativa}
                    ativando={salvarDestino.isPending}
                    onAtivar={() => void ativar()}
                    onVerEntregas={() => navigate(WEBHOOKS)}
                    onOutra={recomecar}
                  />
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
