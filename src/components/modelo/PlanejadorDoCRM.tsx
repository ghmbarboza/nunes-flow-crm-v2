import { useEffect, useId, useMemo, useRef, useState } from "react";
import { LayoutGrid } from "lucide-react";
import { Botao } from "@/components/via";
import {
  AVISO_FUNIL_DOS_DADOS,
  MAX_ETAPAS,
  MAX_NOME_DA_ETAPA,
  alternarArea,
  areasDoMais,
  limparEtapas,
  limparTextoLivre,
  montarModelo,
  ordenarObjetivos,
  principalValido,
  problemaNasEtapas,
  type AreaDoModelo,
  type FunilDaPrevia,
  type MenuDoModelo,
  type ModeloDoCRM,
  type ObjetivoId,
  type RascunhoDoModelo,
} from "@/lib/modeloDoCRM";
import { AjustesDoModelo, type EtapaEmAjuste } from "./AjustesDoModelo";
import { EscolhaDeObjetivos } from "./EscolhaDeObjetivos";
import { PreviaDoCRM } from "./PreviaDoCRM";
import s from "./Planejador.module.css";

/** O que a pessoa aprovou: o rascunho do modelo e o funil como ficou na prévia. */
export interface ResultadoDoPlanejador {
  rascunho: RascunhoDoModelo;
  /** As etapas como ficaram; null quando o funil não se edita aqui (nada a aplicar). */
  etapas: string[] | null;
}

export interface PropsPlanejadorDoCRM {
  /** O setor da empresa (`organizations.business_sector`), para os exemplos da prévia. */
  setor: string | null | undefined;
  /** O nome da empresa, no topo da miniatura. */
  empresa?: string | null;
  /** O modelo já guardado (Refazer, Configurações): a tela abre com as escolhas dele. */
  inicial: ModeloDoCRM | null;
  /** O funil que a prévia mostra, e se dá para mexer nele aqui. */
  funil: FunilDaPrevia;
  /** Onde a tela abre. Padrão: "objetivos". */
  vistaInicial?: "objetivos" | "previa";
  /** "Aprovar" em curso: os botões ficam parados. */
  guardando: boolean;
  /** O erro do último "Aprovar", já em texto para a pessoa. */
  erro: string | null;
  onAprovar: (resultado: ResultadoDoPlanejador) => void;
  /** O rótulo do botão principal. Padrão: "Aprovar" (em Configurações, "Guardar"). */
  rotuloAprovar?: string;
  /** Uma saída ao lado do erro (no onboarding, "Seguir e ajustar depois"). */
  saidaDoErro?: { rotulo: string; onClick: () => void };
  /**
   * Onde o planejador está. "onboarding" (padrão): o título de cada vista é o
   * `<h1>` da fase, centrado, com o selo "Seu CRM" em cima. "configuracoes": o
   * título é um `<h3>`, alinhado à esquerda e sem selo (a seção já tem o dela).
   */
  lugar?: "onboarding" | "configuracoes";
}

/** A prévia já vem com o painel de ajustes ao lado: não há vista só para ajustar. */
type Vista = "objetivos" | "previa";

/** Os objetivos e o principal de quando o menu do rascunho foi montado. */
interface Base {
  objetivos: ObjetivoId[];
  principal: ObjetivoId;
}

const TITULOS: Record<Vista, string> = {
  objetivos: "Para que você vai usar o CRM?",
  previa: "O seu CRM vai ficar assim",
};

const SUB_OBJETIVOS = "Pode marcar mais de uma opção. Eu monto o CRM a partir disso, e você aprova antes de valer.";

/** A prévia já vem com o painel: o subtítulo aponta para ele. Curto: cada linha a mais empurra a prévia para baixo. */
const SUB_PREVIA = "Clique numa área para ver um exemplo e ajuste no painel. Nada é gravado até você aprovar.";

/** A ordem dos interruptores: as áreas do menu, depois as do "Mais". */
const ordemDoPainel = (areas: readonly AreaDoModelo[]): AreaDoModelo[] => [...areas, ...areasDoMais([...areas])];

const ERRO_SEM_OBJETIVO = "Marque pelo menos uma opção.";

/** Quanto o erro ao guardar fica na região viva escondida: o tempo de o leitor de tela anunciar. */
export const ANUNCIO_DO_ERRO_MS = 5000;

const mesmosObjetivos = (a: readonly ObjetivoId[], b: readonly ObjetivoId[]) =>
  a.length === b.length && a.every((id, i) => id === b[i]);

/**
 * O campo que o erro das etapas aponta, para o foco ir até ele. O texto do erro
 * é sempre o de `problemaNasEtapas`; aqui só se acha o lugar: o vazio, o longo,
 * o repetido (o segundo com o nome); com etapa de menos, o último campo; com
 * etapa demais, o primeiro que passou do limite.
 */
function campoDoProblema(nomes: readonly string[]): number {
  const limpas = limparEtapas(nomes);
  const vazio = limpas.findIndex((n) => !n);
  if (vazio >= 0) return vazio;
  const longo = limpas.findIndex((n) => n.length > MAX_NOME_DA_ETAPA);
  if (longo >= 0) return longo;
  const vistas = new Set<string>();
  for (let i = 0; i < limpas.length; i++) {
    const chave = limpas[i].toLocaleLowerCase("pt-BR");
    if (vistas.has(chave)) return i;
    vistas.add(chave);
  }
  if (limpas.length > MAX_ETAPAS) return MAX_ETAPAS;
  return Math.max(0, limpas.length - 1);
}

/**
 * O planejador do CRM: a escolha dos objetivos e a prévia ("O seu CRM vai ficar
 * assim"), com o painel de ajustes ao lado desde o começo. Guarda só o rascunho;
 * quem grava é quem o usa (o passo "Seu CRM" do onboarding e a seção "O seu CRM"
 * de Configurações), no `onAprovar`.
 */
export function PlanejadorDoCRM({
  setor,
  empresa,
  inicial,
  funil,
  vistaInicial = "objetivos",
  guardando,
  erro,
  onAprovar,
  rotuloAprovar = "Aprovar",
  saidaDoErro,
  lugar = "onboarding",
}: PropsPlanejadorDoCRM) {
  const idBase = useId().replace(/:/g, "");
  const idTitulo = `${idBase}-titulo`;

  /* ---------- o rascunho ---------- */
  const [vistaPedida, setVista] = useState<Vista>(vistaInicial);
  const [objetivos, setObjetivos] = useState<ObjetivoId[]>(() => (inicial ? ordenarObjetivos(inicial.objetivos) : []));
  const [principalPedido, setPrincipalPedido] = useState<ObjetivoId | null>(inicial?.principal ?? null);
  const [texto, setTexto] = useState(inicial?.texto_livre ?? "");
  const [menu, setMenu] = useState<MenuDoModelo | null>(() =>
    inicial ? { areas: [...inicial.areas], abre_em: inicial.abre_em } : null,
  );
  const [base, setBase] = useState<Base | null>(() =>
    inicial ? { objetivos: ordenarObjetivos(inicial.objetivos), principal: inicial.principal } : null,
  );
  const proximaChave = useRef(funil.etapas.length);
  const [etapas, setEtapas] = useState<EtapaEmAjuste[]>(() => funil.etapas.map((nome, chave) => ({ chave, nome })));
  // A ordem fica fixa enquanto a prévia está aberta: o interruptor não foge do dedo.
  // É tirada ao abrir a prévia: aqui, com o modelo guardado; depois, a cada "Montar".
  const [ordemDosAjustes, setOrdemDosAjustes] = useState<AreaDoModelo[]>(() =>
    inicial ? ordemDoPainel(inicial.areas) : [],
  );
  const [erroObjetivos, setErroObjetivos] = useState<string | null>(null);
  const [erroFunil, setErroFunil] = useState<string | null>(null);
  // Cada "Aprovar" barrado pelas etapas conta uma vez: o erro, mesmo igual, é anunciado de novo.
  const [vezDoErroFunil, setVezDoErroFunil] = useState(0);
  const [campoComProblema, setCampoComProblema] = useState<number | null>(null);

  // Sem menu montado não há o que mostrar na prévia: fica nos objetivos.
  const vista: Vista = menu ? vistaPedida : "objetivos";
  const principal = principalValido(objetivos, principalPedido);
  const nomes = useMemo(() => etapas.map((e) => e.nome), [etapas]);
  // A prévia e a linha "Seu funil" mostram só as etapas com nome (a vazia ainda está sendo escrita).
  const etapasDaPrevia = useMemo(
    () => (funil.editavel ? limparEtapas(nomes) : funil.etapas).filter(Boolean),
    [funil.editavel, funil.etapas, nomes],
  );
  // O menu que as regras dão para os objetivos da base: desligar e religar uma área a devolve ao lugar dela.
  const montado = useMemo(() => (base ? montarModelo(base.objetivos, base.principal) : null), [base]);
  const parado = guardando;

  /* ---------- foco: o título quando a vista muda; o campo de etapa quando é o caso ---------- */
  const raizRef = useRef<HTMLDivElement>(null);
  const tituloRef = useRef<HTMLHeadingElement>(null);
  const camposRef = useRef<Array<HTMLInputElement | null>>([]);
  const focoNoCampo = useRef<number | null>(null);
  const montou = useRef(false);
  useEffect(() => {
    // Na montagem, o primeiro foco é de quem usa o planejador (a fase, a seção).
    if (!montou.current) {
      montou.current = true;
      return;
    }
    // Troca por erro de etapa: o foco vai ao campo (e o navegador o traz à vista), não ao título.
    if (focoNoCampo.current !== null) return;
    // O botão que trocou a vista pode estar no fim de uma página longa: o começo do
    // planejador volta à vista, sem animação (o `scroll-margin-top` desconta o topo preso).
    const raiz = raizRef.current;
    if (raiz && typeof raiz.scrollIntoView === "function") raiz.scrollIntoView({ block: "start" });
    tituloRef.current?.focus({ preventScroll: true });
  }, [vista]);
  useEffect(() => {
    if (focoNoCampo.current === null) return;
    const i = focoNoCampo.current;
    focoNoCampo.current = null;
    camposRef.current[i]?.focus();
  });

  /* ---------- objetivos ---------- */
  const alternarObjetivo = (id: ObjetivoId, marcado: boolean) => {
    const novos = ordenarObjetivos(marcado ? [...objetivos, id] : objetivos.filter((o) => o !== id));
    setObjetivos(novos);
    // Desmarcar o principal escolhido apaga a escolha: a vez passa pela regra da
    // biblioteca (o 1º marcado na ordem da lista), e marcar de novo não o devolve.
    if (!marcado && principalPedido === id) setPrincipalPedido(null);
    if (novos.length > 0) setErroObjetivos(null);
  };

  const montar = () => {
    if (!principal) {
      setErroObjetivos(ERRO_SEM_OBJETIVO);
      return;
    }
    setErroObjetivos(null);
    const marcados = ordenarObjetivos(objetivos);
    // As mesmas escolhas de quando o menu foi montado: ele fica, com os ajustes já feitos.
    const manter = !!menu && !!base && mesmosObjetivos(base.objetivos, marcados) && base.principal === principal;
    const proximo = manter && menu ? menu : montarModelo(marcados, principal);
    if (!manter) {
      setMenu(proximo);
      setBase({ objetivos: marcados, principal });
    }
    setOrdemDosAjustes(ordemDoPainel(proximo.areas));
    setVista("previa");
  };

  /* ---------- ajustes (o painel ao lado da prévia) ---------- */
  const mudarEtapas = (proximas: EtapaEmAjuste[]) => {
    setEtapas(proximas);
    setErroFunil(null);
    setCampoComProblema(null);
  };

  /** Confere as etapas. Com problema: mostra o erro no painel e foca o campo. */
  const etapasValidas = (): boolean => {
    if (!funil.editavel) return true;
    const problema = problemaNasEtapas(nomes);
    if (!problema) return true;
    const i = campoDoProblema(nomes);
    setErroFunil(problema);
    setVezDoErroFunil((n) => n + 1);
    setCampoComProblema(i);
    focoNoCampo.current = i;
    return false;
  };

  const aprovar = () => {
    if (!menu || !principal || guardando) return;
    if (!etapasValidas()) return;
    onAprovar({
      rascunho: {
        objetivos: ordenarObjetivos(objetivos),
        principal,
        texto_livre: limparTextoLivre(texto),
        areas: [...menu.areas],
        abre_em: menu.abre_em,
      },
      etapas: funil.editavel ? limparEtapas(nomes) : null,
    });
  };

  /* ---------- o anúncio do erro ao guardar ---------- */
  const [anuncio, setAnuncio] = useState("");
  useEffect(() => {
    setAnuncio(erro ?? "");
    if (!erro) return;
    const id = setTimeout(() => setAnuncio(""), ANUNCIO_DO_ERRO_MS);
    return () => clearTimeout(id);
  }, [erro]);

  /* ---------- o cabeçalho ---------- */
  const noOnboarding = lugar === "onboarding";
  const Titulo = noOnboarding ? "h1" : "h3";
  const sub = vista === "objetivos" ? SUB_OBJETIVOS : SUB_PREVIA;

  return (
    <div ref={raizRef} className={s.raiz} data-testid="planejador-do-crm" data-vista={vista} data-lugar={lugar}>
      <header className={s.cab}>
        {noOnboarding ? (
          <span className={s.selo}>
            <LayoutGrid aria-hidden="true" strokeWidth={1.75} />
            Seu CRM
          </span>
        ) : null}
        <Titulo id={idTitulo} ref={tituloRef} className={s.titulo} tabIndex={-1}>
          {TITULOS[vista]}
        </Titulo>
        {sub ? <p className={s.sub}>{sub}</p> : null}
      </header>

      {vista === "objetivos" ? (
        <div className={s.corpoEstreito}>
          <EscolhaDeObjetivos
            idTitulo={idTitulo}
            marcados={objetivos}
            principal={principal}
            texto={texto}
            onAlternar={alternarObjetivo}
            onPrincipal={setPrincipalPedido}
            onTexto={setTexto}
            parado={parado}
          />
          {/* Região viva desde o começo: o erro é anunciado quando entra. */}
          <div aria-live="assertive" className={s.vivo}>
            {erroObjetivos ? (
              <p className={s.erro} data-testid="modelo-erro-objetivos">
                {erroObjetivos}
              </p>
            ) : null}
          </div>
          <div className={s.acoes}>
            <Botao tamanho="grande" disabled={parado} onClick={montar} data-testid="modelo-montar">
              Montar o meu CRM
            </Botao>
          </div>
        </div>
      ) : null}

      {vista === "previa" && menu ? (
        <div className={s.corpoLargo}>
          <div className={s.ladoALado}>
            <div className={s.colunaPrevia}>
              <PreviaDoCRM areas={menu.areas} abreEm={menu.abre_em} etapas={etapasDaPrevia} setor={setor} empresa={empresa} />
              <div className={s.funil}>
                {/* Sem nenhuma etapa com nome (empresa sem funil), não há o que listar. */}
                {etapasDaPrevia.length > 0 ? (
                  <p className={s.funilLinha} data-testid="previa-funil">
                    Seu funil: {etapasDaPrevia.join(" → ")}
                  </p>
                ) : null}
                {/* Funil travado: o motivo já está no painel, em Etapas do funil. */}
                {funil.editavel ? (
                  <p className={s.funilAviso} data-testid="previa-aviso-funil">
                    {AVISO_FUNIL_DOS_DADOS}
                  </p>
                ) : null}
              </div>
            </div>
            <div className={s.colunaPainel}>
              <AjustesDoModelo
                idBase={idBase}
                nivelDoTitulo={noOnboarding ? "h2" : "h4"}
                ordem={ordemDosAjustes}
                menu={menu}
                onAlternarArea={(area, ligada) =>
                  setMenu((m) => (m ? alternarArea(m, area, ligada, montado ?? m) : m))
                }
                funilEditavel={funil.editavel}
                motivoDoFunil={funil.motivo}
                etapas={etapas}
                onRenomear={(i, nome) => mudarEtapas(etapas.map((e, j) => (j === i ? { ...e, nome } : e)))}
                onTirar={(i) => {
                  mudarEtapas(etapas.filter((_, j) => j !== i));
                  // O foco não cai no vazio: vai ao campo que ficou no lugar (ou ao último).
                  focoNoCampo.current = Math.min(i, etapas.length - 2);
                }}
                onAdicionar={() => {
                  mudarEtapas([...etapas, { chave: proximaChave.current++, nome: "" }]);
                  focoNoCampo.current = etapas.length;
                }}
                erroDoFunil={erroFunil}
                vezDoErro={vezDoErroFunil}
                indiceComProblema={campoComProblema}
                refDaEtapa={(i, el) => {
                  camposRef.current[i] = el;
                }}
                parado={parado}
              />
            </div>
          </div>
          {/* O anúncio é da região viva fixa, no fim do planejador: aqui é só o que se vê. */}
          {erro ? (
            <div className={s.erroGuardar} data-testid="modelo-erro">
              <p className={s.erroGuardarTexto}>{erro}</p>
              {saidaDoErro ? (
                <Botao
                  variante="contorno"
                  tamanho="compacto"
                  onClick={saidaDoErro.onClick}
                  data-testid="modelo-seguir-sem-guardar"
                >
                  {saidaDoErro.rotulo}
                </Botao>
              ) : null}
            </div>
          ) : null}
          {/* Depois do painel: quem lê ou anda pelo Tab olha, ajusta e só então aprova. A
              partir de 720 px a barra fica presa ao pé da tela (o CSS), sempre à mão. */}
          <div className={s.acoes}>
            <Botao carregando={guardando} onClick={aprovar} data-testid="modelo-aprovar">
              {rotuloAprovar}
            </Botao>
            <Botao
              variante="discreto"
              disabled={parado}
              onClick={() => setVista("objetivos")}
              data-testid="modelo-nao-e-isso"
            >
              Não é isso
            </Botao>
          </div>
        </div>
      ) : null}

      {/* O erro ao guardar, para o leitor de tela: a região existe antes do texto e
          fica fora das vistas, então só anuncia quando o erro muda (voltar à prévia não repete).
          O texto sai dela pouco depois: quem lê a página o encontra uma vez só, na caixa visível. */}
      <div className={s.sr} aria-live="assertive">
        {anuncio}
      </div>
    </div>
  );
}
