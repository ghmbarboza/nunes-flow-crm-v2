import { useEffect, useState } from "react";
import { toast } from "sonner";
import { AreaTexto, Botao, Campo, Cartao, CartaoTopo, Esqueleto, EstadoVazio } from "@/components/via";
import { Switch } from "@/components/ui/switch";
import { ANALYSIS_PADRAO, useAnalysisConfig, useSaveAnalysisConfig, useSaveStageCriteria, useStageCriteria, type AnalysisConfig } from "@/hooks/useClientMemory";
import { LinhaDoInterruptor } from "./pecas";
import { s } from "./estilos";

/**
 * IA > Análises: quando a IA analisa a conversa (1ª mensagem e a cada N),
 * confiança mínima para mexer na etapa e os critérios escritos por etapa.
 */
export function AnalysisSettingsPanel() {
  const { data: salvo, isLoading } = useAnalysisConfig();
  const salvar = useSaveAnalysisConfig();
  const { data: etapas, isLoading: carregandoEtapas } = useStageCriteria();
  const salvarCriterio = useSaveStageCriteria();
  const [cfg, setCfg] = useState<AnalysisConfig>(ANALYSIS_PADRAO);
  const [criterios, setCriterios] = useState<Record<string, string>>({});
  // A etapa cujo critério está gravando: só o botão dela mostra o carregando.
  const [gravandoEtapa, setGravandoEtapa] = useState<string | null>(null);

  useEffect(() => { if (salvo) setCfg(salvo); }, [salvo]);
  useEffect(() => {
    if (etapas) setCriterios(Object.fromEntries(etapas.map((e) => [e.id, e.ai_trigger_criteria ?? ""])));
  }, [etapas]);

  const gravar = async () => {
    try {
      await salvar.mutateAsync({ enabled: cfg.enabled, every_messages: Math.max(1, Math.min(50, cfg.every_messages)), min_confidence: Math.max(0, Math.min(100, cfg.min_confidence)) });
      // Fica: nada na tela muda ao salvar este formulário.
      toast.success("Configuração da análise salva.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível salvar.");
    }
  };
  const gravarCriterio = async (id: string) => {
    setGravandoEtapa(id);
    try {
      await salvarCriterio.mutateAsync({ id, criteria: criterios[id] ?? "" });
      toast.success("Critério salvo.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível salvar.");
    } finally {
      setGravandoEtapa(null);
    }
  };

  if (isLoading) return <Esqueleto forma="bloco" altura={160} raio="card" rotulo="Carregando a análise" />;
  return (
    <div className={s.secoes} data-testid="ai-analysis">
      <Cartao ariaLabelledby="analise-titulo">
        <CartaoTopo
          id="analise-titulo"
          titulo="Análise depois da conversa"
          apoio="Depois de responder, a IA relê a conversa e anota o que descobriu do cliente."
        />
        <p className={s.texto}>
          Empresa, cargo, dor, orçamento, prazo, interesses, objeções e a qualificação da IA, de 0 a 100. Tudo aparece na ficha do contato, em "O que a IA sabe".
          A análise também preenche a qualificação do negócio aberto quando ela está vazia. O contato ganha pontos na primeira vez que a qualificação da IA chega a 70.
        </p>
        <LinhaDoInterruptor texto="Analisar as conversas automaticamente">
          <Switch checked={cfg.enabled} onCheckedChange={(v) => setCfg({ ...cfg, enabled: v })} data-testid="analysis-enabled" />
        </LinhaDoInterruptor>
        <div className={s.grade} data-colunas="2">
          <Campo
            id="an-every" rotulo="Analisar na 1ª mensagem e depois a cada quantas mensagens do cliente" type="number" min={1} max={50}
            value={cfg.every_messages} onChange={(e) => setCfg({ ...cfg, every_messages: Number(e.target.value) || 5 })} data-testid="analysis-every"
          />
          <Campo
            id="an-conf" rotulo="Confiança mínima para mexer na etapa (0 a 100)" type="number" min={0} max={100}
            value={cfg.min_confidence} onChange={(e) => setCfg({ ...cfg, min_confidence: Number(e.target.value) || 70 })} data-testid="analysis-confidence"
          />
        </div>
        <p className={s.meta}>
          Se a análise bater com o critério de uma etapa, a IA move o negócio (modo "mover" em Ações no funil) ou só sugere para a equipe (modo "sugerir").
        </p>
        <div className={s.botoes}>
          <Botao onClick={gravar} carregando={salvar.isPending} data-testid="analysis-save">Salvar</Botao>
        </div>
      </Cartao>

      <Cartao ariaLabelledby="criterios-titulo">
        <CartaoTopo
          id="criterios-titulo"
          titulo="Critérios por etapa"
          apoio="Escreva o que precisa ter acontecido na conversa para o negócio estar em cada etapa. Etapa sem critério a IA não considera."
        />
        {carregandoEtapas ? (
          <Esqueleto forma="bloco" altura={80} raio="item" rotulo="Carregando as etapas" />
        ) : (etapas ?? []).length === 0 ? (
          <EstadoVazio compacto oQueFalta="Nenhuma etapa no funil" porQueImporta="Crie as etapas em Configurações › Funil." acao={null} nivelTitulo={3} />
        ) : (etapas ?? []).map((e) => {
          const igual = (criterios[e.id] ?? "") === (e.ai_trigger_criteria ?? "");
          return (
            <div key={e.id} className={s.pilha} data-testid={`criteria-${e.id}`}>
              <AreaTexto
                id={`crit-${e.id}`} rotulo={e.name} linhas={2} value={criterios[e.id] ?? ""}
                onChange={(ev) => setCriterios({ ...criterios, [e.id]: ev.target.value })}
                placeholder="Ex.: o cliente confirmou orçamento e pediu proposta"
              />
              <div className={s.botoes}>
                <Botao
                  variante="contorno" tamanho="compacto" onClick={() => gravarCriterio(e.id)}
                  carregando={gravandoEtapa === e.id} disabled={igual || (gravandoEtapa !== null && gravandoEtapa !== e.id)}
                  aria-label={`Salvar o critério de ${e.name}`}
                >
                  Salvar
                </Botao>
              </div>
            </div>
          );
        })}
      </Cartao>
    </div>
  );
}
