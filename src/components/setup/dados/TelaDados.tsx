import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, ChevronRight, FileSpreadsheet, Sparkles, Users } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useOrgId } from "@/hooks/useOrgId";
import { useImports, type ImportRow } from "@/hooks/useImportacao";
import {
  lossReasonsForSector,
  useApplyPipeline,
  useOrganization,
  useSaveSetupStep,
  useSetupProgress,
  useSkipSetupStep,
} from "@/hooks/useSetup";
import { Botao, Esqueleto, movimentoReduzido, rolarAteEMedir, useVooSimbolo } from "@/components/via";
import { ImportadorPlanilha } from "@/components/importacao/ImportadorPlanilha";
import { ImportadorCrm } from "@/components/importacao/ImportadorCrm";
import { useComecarImportacao } from "@/components/importacao/useComecarImportacao";
import { AlturaAnimada, useTrocaSuave } from "@/components/setup/telas/Painel";
import { PREFIXO_FUNIL, marcaDoFunil } from "@/components/setup/dados/marcas";
import { useGuardaDaChegada } from "@/components/setup/chegada";
import { ErroComTextoProprio, MotorOcupado } from "@/components/importacao/textos";
import { consumirVoltaDoSistema, temVoltaDoSistema, voltouDaConversa } from "@/lib/voltaDaConexao";
import { contagemEmTexto, entraramDoResumo, temDadosImportados, textoDaBarra } from "@/lib/importacaoResumo";
import type { ContagemPorTipo, EstadoDaImportacao, PlanoDeImportacao } from "@/lib/importacaoTipos";
import s from "./TelaDados.module.css";

export const TITULO_ESCOLHA = "Você já tem clientes em outro lugar?";
export const TITULO_JA_IMPORTOU = "Seus dados já estão aqui";
// O de/para fica logo acima do erro, na mesma tela: "Voltar" descartaria o arquivo.
export const TEXTO_FUNIL_NAO_CABE = "Sua empresa já tem negócios: o funil fica como está. Confira as etapas acima.";

/** O funil da prévia não cabe mais: o importador mostra este texto sozinho, sem o "Não deu para começar". */
class FunilNaoCabe extends ErroComTextoProprio {
  constructor() {
    super(TEXTO_FUNIL_NAO_CABE);
    this.name = "FunilNaoCabe";
  }
}

const ID_TITULO = "dados-titulo";
const ID_TRAZER = "dados-linha-trazer";
const ID_MIRA = "dados-nasce-mira";
const ID_PAINEL = "dados-painel";
const idAba = (a: Aba) => `dados-aba-${a}`;

/** Tempos da chegada do login, os mesmos da TelaCanal: mira, voo, o cartão nasce, a entrada termina. */
const CHEGADA = { mira: 60, voo: 900, nasce: 1080, entrada: 780 } as const;

type Entrada = "espera" | "nascendo" | null;
type Aba = "planilha" | "crm";
type Vista = "carregando" | "escolha" | "importador" | "ja";

const ABAS: { id: Aba; rotulo: string }[] = [
  { id: "planilha", rotulo: "Planilha" },
  { id: "crm", rotulo: "Outro CRM" },
];

/** Quantos negócios a empresa tem. `soReais` deixa de fora os de exemplo (que saem antes de importar). */
async function contarNegocios(orgId: string, soReais: boolean): Promise<number> {
  let consulta = supabase.from("deals").select("id", { count: "exact", head: true }).eq("org_id", orgId);
  if (soReais) consulta = consulta.eq("is_demo", false);
  const { count, error } = await consulta;
  if (error) throw error;
  return count ?? 0;
}

/** O plano traz negócios: a planilha de negócios, ou o CRM com negócios na lista. */
function trazNegocios(plano: PlanoDeImportacao): boolean {
  return plano.tipo === "planilha" ? plano.kind === "deals" : plano.kinds.includes("deals");
}

const CHAVE: Record<string, keyof ContagemPorTipo> = {
  contacts: "contatos",
  companies: "empresas",
  deals: "negocios",
  activities: "atividades",
};

function numero(stats: unknown, chave: string): number {
  if (!stats || typeof stats !== "object") return 0;
  const v = Number((stats as Record<string, unknown>)[chave]);
  return Number.isFinite(v) ? v : 0;
}

/**
 * O que entrou em todas as importações que valem. Conta os criados: importar
 * de novo atualiza os mesmos registros, e somar os atualizados contaria duas
 * vezes. Só sem nenhum criado (raro) vale o que foi atualizado.
 */
function contagemDoHistorico(imports: Pick<ImportRow, "status" | "stats" | "kind">[]): string {
  const validas = imports.filter((i) => i.status !== "undone");
  const somar = (comAtualizados: boolean) => {
    const c: ContagemPorTipo = { contatos: 0, empresas: 0, negocios: 0, atividades: 0 };
    for (const i of validas) {
      const k = CHAVE[i.kind];
      if (k) c[k] += numero(i.stats, "created") + (comAtualizados ? numero(i.stats, "updated") : 0);
    }
    return contagemEmTexto(c);
  };
  return somar(false) || somar(true);
}

/** O que entrou na importação que o motor desta aba concluiu ("" se nada entrou). */
function entrouNoMotor(estado: EstadoDaImportacao): string {
  return estado.fase === "concluida" ? contagemEmTexto(entraramDoResumo(estado.resumo)) : "";
}

/** A frase sob "Seus dados já estão aqui". */
function subDoJaImportou(estado: EstadoDaImportacao, imports: ImportRow[]): string {
  if (estado.fase === "rodando") return `Seus dados estão chegando: ${textoDaBarra(estado)}.`;
  const contagem = contagemDoHistorico(imports) || entrouNoMotor(estado);
  return contagem ? `Entraram ${contagem}.` : "";
}

/**
 * O passo "Seus dados" do onboarding, depois do CRM planejado: os clientes que
 * a pessoa já tem.
 *
 * Duas escolhas no cartão: "Trazer meus dados" abre o importador (planilha ou
 * outro CRM, os mesmos de Configurações em modo onboarding) e "Começar do zero"
 * segue com o CRM limpo. A importação roda no motor da aba enquanto a pessoa
 * segue. Quem já trouxe dados (ou tem a importação desta aba rodando) vê
 * "Seus dados já estão aqui", sem importar de novo.
 *
 * Chegando com o símbolo em voo, o cartão nasce dele (como a TelaCanal). De
 * volta da conversa "Conectar meu sistema", não: o símbolo em voo é o da
 * conversa, sumindo. Vindo do passo "Seu CRM" não há símbolo em voo: a tela só entra.
 *
 * De volta da conversa "Conectar meu sistema" (o cartão "Outros") com uma
 * conexão começada, a etapa fecha sozinha, uma vez: grava `dados` e segue,
 * mostrando o carregando. Se não gravar, o aviso de sempre e a escolha.
 */
export interface PropsTelaDados {
  onPronto: () => void;
  /**
   * A tela entrou no lugar de um botão que a pessoa acabou de clicar ("Aprovar"
   * ou "Seguir e ajustar depois", no passo "Seu CRM"): ignora cliques no primeiro
   * segundo, para a segunda batida de um duplo clique não cair em "Começar do
   * zero". Numa reabertura do onboarding não há clique antes: fica desligada.
   */
  guardarChegada?: boolean;
}

export function TelaDados({ onPronto, guardarChegada = false }: PropsTelaDados) {
  const segurarNaChegada = useGuardaDaChegada(guardarChegada);
  const orgId = useOrgId();
  const { data: progresso } = useSetupProgress();
  const { data: org } = useOrganization();
  const imports = useImports();
  const { estado, temDemo, comecar } = useComecarImportacao();
  const aplicarFunil = useApplyPipeline();
  const salvarEtapa = useSaveSetupStep();
  const pularEtapa = useSkipSetupStep();
  // O funil vem com os dados só na empresa sem negócios de verdade.
  const negociosReais = useQuery({
    queryKey: ["deals", orgId, "reais"],
    enabled: !!orgId,
    queryFn: () => contarNegocios(orgId!, true),
  });
  // Negócios contados no "Importar e seguir" (já sem o exemplo). Com algum, o
  // funil prometido não cabe mais: o importador passa a mostrar o de/para.
  const [negociosNaHora, setNegociosNaHora] = useState(0);
  const funilLivre = negociosReais.data === 0 && negociosNaHora === 0;

  const voo = useVooSimbolo();
  const vooRef = useRef(voo);
  vooRef.current = voo;
  // De volta da conversa "Conectar meu sistema" (com ou sem conexão), o símbolo
  // em voo é o dela, ainda sumindo: não vem pousar no cartão. Lido na primeira
  // pintura, antes de o efeito da volta gastar a marca.
  const [voltouAgora] = useState(() => voltouDaConversa(orgId));
  const [chegouVoando] = useState(() => voo.ativo && !movimentoReduzido() && !voltouAgora);
  const [entrada, setEntrada] = useState<Entrada>(chegouVoando ? "espera" : null);

  // De volta da conversa com uma conexão começada: a etapa fecha sozinha. A
  // primeira pintura já olha a marca (sem gastar), para a escolha não piscar
  // antes do carregando; quem lê e apaga é o efeito, uma vez.
  const [voltouDoSistema, setVoltouDoSistema] = useState(() => temVoltaDoSistema(orgId));
  const leuVoltaRef = useRef(false);

  const [abriuImportador, setAbriuImportador] = useState(false);
  const [aba, setAba] = useState<Aba>("planilha");
  const [gravando, setGravando] = useState(false);
  // "Importar e seguir" em curso: o ref trava na hora (dois cliques no mesmo
  // render), o estado desliga as abas e o "Voltar".
  const comecandoRef = useRef(false);
  const [comecando, setComecando] = useState(false);

  const listaDeImports = imports.data ?? [];
  // Uma importação concluída nesta aba só conta se algo entrou: a que deu
  // erro em tudo não é "Seus dados já estão aqui".
  const jaImportou = temDadosImportados(listaDeImports) || estado.fase === "rodando" || entrouNoMotor(estado) !== "";
  // Erro ao ler o histórico não prende a pessoa: mostra a escolha.
  const carregando = imports.isLoading && estado.fase === "parada";
  const alvo: Vista = voltouDoSistema ? "carregando" : abriuImportador ? "importador" : carregando ? "carregando" : jaImportou ? "ja" : "escolha";
  const { atual: vista, saindo } = useTrocaSuave<Vista>(alvo);

  /* ---------- foco no título ao trocar de vista (só quando a pessoa pediu) ---------- */
  const focarTitulo = useRef(false);
  useEffect(() => {
    if (!focarTitulo.current || saindo) return;
    focarTitulo.current = false;
    document.getElementById(ID_TITULO)?.focus({ preventScroll: true });
  }, [vista, saindo]);

  /* ---------- chegada do login ---------- */
  useEffect(() => {
    const v = vooRef.current;
    if (!v.ativo) return;
    if (voltouAgora) {
      // O símbolo é o da conversa: sai de cena (se a pessoa saiu no meio do voo
      // de chegada da conversa, ninguém mais o tiraria).
      v.soltar({ desvanecer: true });
      return;
    }
    const focarEntrada = () => {
      const el = document.getElementById(ID_TRAZER) ?? document.getElementById(ID_TITULO);
      el?.focus({ preventScroll: true });
    };
    if (movimentoReduzido()) {
      v.soltar();
      setTimeout(focarEntrada, 0);
      return;
    }
    const ts: Array<ReturnType<typeof setTimeout>> = [];
    let vivo = true;
    const nascer = (aposMs: number) => {
      ts.push(
        setTimeout(() => {
          setEntrada("nascendo");
          vooRef.current.soltar({ desvanecer: true });
        }, aposMs),
        setTimeout(() => {
          setEntrada(null);
          focarEntrada();
        }, aposMs + CHEGADA.entrada),
      );
    };
    ts.push(
      setTimeout(() => {
        void rolarAteEMedir(ID_MIRA).then((ponto) => {
          if (!vivo) return;
          if (!ponto) {
            nascer(0);
            return;
          }
          void vooRef.current.voar({ ...ponto, tamanho: 96 }, { duracaoMs: CHEGADA.voo });
          ts.push(setTimeout(() => vooRef.current.legenda(null), CHEGADA.voo));
          nascer(CHEGADA.nasce);
        });
      }, CHEGADA.mira),
    );
    return () => {
      vivo = false;
      ts.forEach(clearTimeout);
    };
  }, [voltouAgora]);

  /* ---------- ações ---------- */

  const abrirImportador = () => {
    // "Começar do zero" gravando: a tela já vai sair para a assistente.
    if (gravando) return;
    focarTitulo.current = true;
    setAba("planilha");
    setAbriuImportador(true);
  };

  const voltar = () => {
    focarTitulo.current = true;
    setAbriuImportador(false);
  };

  const comecarDoZero = async () => {
    if (gravando) return;
    // Revista pelo "Voltar" com a etapa já concluída: seguir sem importar não a vira pulada.
    if (progresso?.completed_steps?.includes("dados")) {
      onPronto();
      return;
    }
    setGravando(true);
    try {
      // Sem dado importado válido (lido do histórico), a marca do funil que o
      // Refazer guardou é de uma importação desfeita: sai, e a conversa aplica
      // o funil do setor. Com o histórico sem carregar, não se mexe nela.
      const limparMarcasDoFunil = imports.data !== undefined && !jaImportou;
      await pularEtapa.mutateAsync({ step: "dados", limparMarcasDoFunil });
    } catch {
      toast.error("Não deu para registrar a etapa. Confira a sua internet e tente de novo.");
      setGravando(false);
      return;
    }
    onPronto();
  };

  const seguir = async () => {
    if (gravando) return;
    setGravando(true);
    try {
      await salvarEtapa.mutateAsync({ step: "dados" });
    } catch {
      toast.error("Não deu para registrar a etapa. Confira a sua internet e tente de novo.");
      setGravando(false);
      setVoltouDoSistema(false);
      return;
    }
    onPronto();
  };

  /* ---------- a volta da conversa "Conectar meu sistema" ---------- */
  const seguirRef = useRef(seguir);
  seguirRef.current = seguir;
  useEffect(() => {
    // Uma vez por montagem: o ref segura o 2º efeito do StrictMode (e a marca
    // já sai na primeira leitura).
    if (!orgId || leuVoltaRef.current) return;
    leuVoltaRef.current = true;
    if (!consumirVoltaDoSistema(orgId)) {
      setVoltouDoSistema(false);
      return;
    }
    setVoltouDoSistema(true);
    void seguirRef.current();
  }, [orgId]);

  /**
   * As marcas do funil, aplicando o funil da origem quando ele vem com os
   * dados e a empresa não tem negócio nenhum (contados agora, já sem os de
   * exemplo). Com negócios, o funil fica como está.
   */
  const prepararFunil = async (plano: PlanoDeImportacao): Promise<string[]> => {
    if (plano.funil?.length) {
      if (!orgId) throw new Error("Organização não carregada. Recarregue a página.");
      const negocios = await contarNegocios(orgId, false);
      if (negocios > 0) {
        // A prévia prometeu este funil, mas um negócio chegou antes (ou ficou
        // um de exemplo): nada se aplica, e a pessoa revê o de/para.
        setNegociosNaHora(negocios);
        void negociosReais.refetch();
        throw new FunilNaoCabe();
      }
      await aplicarFunil.mutateAsync({ stages: plano.funil, lossReasons: lossReasonsForSector(org?.business_sector) });
      return [marcaDoFunil(plano.tipo === "planilha" ? "planilha" : plano.provedor)];
    }
    // Uma origem já gravada (de uma importação anterior) não se perde.
    const temMarca = (progresso?.completed_steps ?? []).some((m) => m.startsWith(PREFIXO_FUNIL));
    if (trazNegocios(plano) && !temMarca) return [marcaDoFunil("mantido")];
    return [];
  };

  /**
   * "Importar e seguir": limpar o exemplo, o funil, a etapa e o motor, nessa
   * ordem. Erro antes do motor fica na tela do importador e nada roda.
   */
  const importar = async (plano: PlanoDeImportacao) => {
    // Outro "Importar e seguir" (pela outra aba) ainda começando: não roda junto.
    if (comecandoRef.current) throw new MotorOcupado();
    comecandoRef.current = true;
    setComecando(true);
    try {
      await comecar(plano, {
        antesDeIniciar: async () => {
          const marcas = await prepararFunil(plano);
          await salvarEtapa.mutateAsync({ step: "dados", marcas });
        },
      });
    } catch (e) {
      comecandoRef.current = false;
      setComecando(false);
      throw e;
    }
    onPronto();
  };

  const trocarAba = (nova: Aba) => {
    if (comecandoRef.current) return;
    setAba(nova);
  };

  const trocarAbaPeloTeclado = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft" && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    if (comecandoRef.current) return;
    const i = ABAS.findIndex((a) => a.id === aba);
    const prox =
      e.key === "Home" ? 0 : e.key === "End" ? ABAS.length - 1 : (i + (e.key === "ArrowRight" ? 1 : -1) + ABAS.length) % ABAS.length;
    setAba(ABAS[prox].id);
    document.getElementById(idAba(ABAS[prox].id))?.focus();
  };

  /* ---------- tela ---------- */

  const titulo = vista === "ja" ? TITULO_JA_IMPORTOU : TITULO_ESCOLHA;
  const sub = vista === "ja" ? subDoJaImportou(estado, listaDeImports) : "";

  return (
    <section
      className={s.secao}
      data-identidade="via"
      data-testid="dados-tela"
      data-vista={vista}
      data-chegada={entrada ?? undefined}
      aria-labelledby={ID_TITULO}
      onClickCapture={segurarNaChegada}
    >
      <div className={s.pagina}>
        <header className={s.cab} data-entrada={chegouVoando ? undefined : ""}>
          <span className={s.selo}>
            <Users aria-hidden="true" strokeWidth={1.75} />
            Seus dados
          </span>
          <h1 id={ID_TITULO} className={s.titulo} tabIndex={-1}>
            {titulo}
          </h1>
          {sub && (
            <p className={s.sub} data-testid="dados-ja-importou-sub">
              {sub}
            </p>
          )}
        </header>

        <div className={s.palco} data-entrada={chegouVoando ? undefined : ""} style={{ "--via-ordem": 1 } as CSSProperties}>
          <span id={ID_MIRA} className={s.nasceMira} aria-hidden="true" />
          <div className={s.cartao} data-chegada={entrada ?? undefined} data-testid="dados-cartao">
            <div {...(entrada === "espera" ? { inert: "" } : {})}>
              <AlturaAnimada>
                <div key={vista} className={s.vista} data-saindo={saindo || undefined}>
                  {vista === "carregando" && (
                    <div className={s.espera}>
                      <Esqueleto forma="bloco" altura={168} raio="card" rotulo="Carregando" />
                    </div>
                  )}

                  {vista === "escolha" && (
                    <ul className={s.lista}>
                      <li>
                        <button
                          type="button"
                          id={ID_TRAZER}
                          className={s.linha}
                          onClick={abrirImportador}
                          aria-disabled={gravando || undefined}
                          data-testid="dados-trazer"
                        >
                          <span className={s.ladrilho} aria-hidden="true">
                            <FileSpreadsheet size={22} strokeWidth={1.75} />
                          </span>
                          <span className={s.texto}>
                            <span className={s.nome}>Trazer meus dados</span>
                            <span className={s.frase}>De uma planilha ou de outro CRM. Eles entram enquanto você segue.</span>
                          </span>
                          <ChevronRight className={s.seta} size={18} strokeWidth={1.75} aria-hidden="true" />
                        </button>
                      </li>
                      <li>
                        <button
                          type="button"
                          className={s.linha}
                          onClick={() => void comecarDoZero()}
                          aria-disabled={gravando || undefined}
                          aria-busy={gravando || undefined}
                          data-testid="dados-zero"
                        >
                          <span className={s.ladrilho} aria-hidden="true">
                            <Sparkles size={22} strokeWidth={1.75} />
                          </span>
                          <span className={s.texto}>
                            <span className={s.nome}>Começar do zero</span>
                            <span className={s.frase}>Um CRM limpo, pronto para os primeiros clientes.</span>
                          </span>
                          <ChevronRight className={s.seta} size={18} strokeWidth={1.75} aria-hidden="true" />
                        </button>
                      </li>
                    </ul>
                  )}

                  {vista === "importador" && (
                    <div className={s.painel}>
                      <div className={s.abas} role="tablist" aria-label="De onde vêm os dados" onKeyDown={trocarAbaPeloTeclado}>
                        {ABAS.map((a) => (
                          <button
                            key={a.id}
                            type="button"
                            role="tab"
                            id={idAba(a.id)}
                            className={s.aba}
                            aria-selected={aba === a.id}
                            aria-controls={ID_PAINEL}
                            tabIndex={aba === a.id ? 0 : -1}
                            disabled={comecando && aba !== a.id}
                            aria-disabled={comecando || undefined}
                            onClick={() => trocarAba(a.id)}
                            data-testid={idAba(a.id)}
                          >
                            {a.rotulo}
                          </button>
                        ))}
                      </div>
                      <div id={ID_PAINEL} role="tabpanel" aria-labelledby={idAba(aba)} className={s.formulario}>
                        {aba === "planilha" ? (
                          <ImportadorPlanilha
                            key="planilha"
                            modo="onboarding"
                            funilLivre={funilLivre}
                            avisoDemo={temDemo}
                            onConfirmar={importar}
                            estado={estado}
                            onVoltar={voltar}
                          />
                        ) : (
                          <ImportadorCrm
                            key="crm"
                            modo="onboarding"
                            funilLivre={funilLivre}
                            avisoDemo={temDemo}
                            onConfirmar={importar}
                            estado={estado}
                            onVoltar={voltar}
                          />
                        )}
                      </div>
                    </div>
                  )}

                  {vista === "ja" && (
                    <div className={s.acoes} data-testid="dados-ja-importou">
                      <Botao
                        tamanho="grande"
                        iconeDepois={<ArrowRight size={18} strokeWidth={2} />}
                        onClick={() => void seguir()}
                        carregando={gravando}
                        data-testid="dados-seguir"
                      >
                        Seguir
                      </Botao>
                      <Botao variante="discreto" onClick={abrirImportador} disabled={gravando} data-testid="dados-trazer-mais">
                        Trazer mais dados
                      </Botao>
                    </div>
                  )}
                </div>
              </AlturaAnimada>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
