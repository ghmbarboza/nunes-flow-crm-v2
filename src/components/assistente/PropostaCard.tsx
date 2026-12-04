import { memo, useEffect, useId, useMemo, useRef, useState, type RefObject } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Check, ChevronDown, CircleAlert } from "lucide-react";
import { Aviso } from "@/components/via/Aviso";
import { Botao } from "@/components/via/Botao";
import { cx, type Classes } from "@/components/via/cx";
import { useAssistente } from "@/components/assistente/AssistenteContext";
import { useAplicarProposta, useDescartarProposta, useProposta } from "@/hooks/usePropostaAssistente";
import {
  LINHAS_DO_AJUSTE, TEXTO_DO_MOTIVO, inicioDaProposta, temMudancaParaAplicar,
  type MotivoDaDecisao, type PropostaAssistente, type ResultadoDaDecisao, semMarcadorDeLista } from "@/lib/assistente/propostas";
import { diffDeLinhas, linhasMudadas, trechosDoDiff, type ItemDoTrecho, type LinhaDoDiff } from "@/lib/diffDeLinhas";
import estilos from "./PropostaCard.module.css";

const s = estilos as Classes<
  | "card" | "titulo" | "resumo" | "secao" | "secaoTitulo" | "lista" | "mudanca" | "porQue" | "evidencia"
  | "fora" | "foraTitulo" | "link" | "alerta" | "verPrompt" | "seta" | "aberta" | "diff" | "linha" | "novo" | "removido"
  | "acoes" | "editor" | "editorRotulo" | "editorCampo" | "progresso" | "etapas" | "etapa" | "marca" | "feita" | "atual"
  | "proxima" | "segundos" | "nota" | "desfecho" | "desfechoTexto" | "apoio" | "carregando" | "pulo"
>;

/** Até quantas mudanças o card mostra (o otimizador também corta em 6). */
const MAX_MUDANCAS = 6;
const ABA = {
  conhecimento: "/settings/ia?aba=knowledge",
  origens: "/settings/ia?aba=origens",
  versoes: "/settings/ia?aba=versions",
};

type Decisao = { tipo: "aplicada"; versao: number | null } | { tipo: "descartada" };

/** Segundos desde `inicio` (ms), de 1 em 1 segundo, só enquanto `ativo`. */
function useSegundos(inicio: number, ativo: boolean): number {
  const [agora, setAgora] = useState(() => Date.now());
  useEffect(() => {
    if (!ativo) return;
    setAgora(Date.now());
    const t = window.setInterval(() => setAgora(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [ativo]);
  return Number.isFinite(inicio) ? Math.max(0, Math.floor((agora - inicio) / 1000)) : 0;
}

/** O progresso enquanto gera. `inicio`: de quando conta a idade (inicioDaProposta). */
function Progresso({ inicio }: { inicio: number }) {
  const segundos = useSegundos(inicio, true);
  return (
    <div className={cx(s.card, s.progresso)} data-testid="proposta-progresso">
      <p className={s.titulo}>Preparando a proposta</p>
      <ol className={s.etapas}>
        <li className={cx(s.etapa, s.feita)}>
          <span className={s.marca} aria-hidden="true"><Check size={14} strokeWidth={2.25} /></span>
          <span>Li o seu negócio e a configuração da IA</span>
          <span className="sr-only"> (feito)</span>
        </li>
        <li className={cx(s.etapa, s.atual)} aria-current="step">
          <span className={s.marca} aria-hidden="true" />
          <span>Escrevendo a proposta</span>
          {/* O contador muda a cada segundo: fora do que o leitor de tela anuncia. */}
          <span className={s.segundos} aria-hidden="true" data-testid="proposta-segundos">{segundos} s</span>
        </li>
        <li className={cx(s.etapa, s.proxima)}>
          <span className={s.marca} aria-hidden="true" />
          <span>Conferindo antes de mostrar</span>
        </li>
      </ol>
      <p className={s.nota}>Leva cerca de 1 minuto. Pode continuar usando o CRM.</p>
    </div>
  );
}

function LinkDoCrm({ para, onNavegar, children, testId }: { para: string; onNavegar: () => void; children: string; testId: string }) {
  return <Link to={para} onClick={onNavegar} className={s.link} data-testid={testId}>{children}</Link>;
}

function ListaSimples({ itens }: { itens: string[] }) {
  return <ul className={s.lista}>{itens.map((x, i) => <li key={i}>{x}</li>)}</ul>;
}

/** Para onde vai o foco no próximo desenho: o desfecho, o botão de editar ou o campo. */
type Foco = "desfecho" | "editar" | "campo" | "descartar" | null;

/** O texto da região de status fixa do card, que o leitor de tela anuncia quando muda. */
function textoDoEstado(mostrar: string | undefined, versao: number | null, pronta: boolean): string {
  if (mostrar === "aplicada") return versao != null ? `Aplicada como versão ${versao}` : "Proposta aplicada";
  if (mostrar === "descartada") return "Proposta descartada";
  if (mostrar === "gerando") return "Preparando a proposta";
  if (mostrar === "falhou") return "A proposta falhou";
  if (mostrar === "pendente" && pronta) return "Proposta pronta";
  return "";
}

/**
 * O card da proposta de prompt do assistente, dentro da resposta: o progresso
 * enquanto gera e, pronta, o que muda, o que fica fora do prompt, o diff e os
 * botões. Nada muda na IA sem o clique em Aplicar (o banco confere de novo).
 * `vistaEm`: quando a resposta com a proposta chegou (a idade conta daqui).
 */
export function PropostaCard({ id, onNavegar, vistaEm }: { id: string; onNavegar: () => void; vistaEm?: number }) {
  const { proposta, situacao, completa, erro, tentarDeNovo } = useProposta(id, vistaEm);
  const { atualizarProposta, acao, controleDoShow } = useAssistente();
  const aplicarProposta = useAplicarProposta();
  const descartarProposta = useDescartarProposta();
  const [decisao, setDecisao] = useState<Decisao | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  // O prompt mudou depois da proposta: aplicar não tem mais volta, só descartar.
  const [promptMudou, setPromptMudou] = useState(false);
  const [ocupado, setOcupado] = useState<"aplicar" | "descartar" | null>(null);
  const [editando, setEditando] = useState(false);
  const [texto, setTexto] = useState("");
  const [verPrompt, setVerPrompt] = useState(false);
  const [foco, setFoco] = useState<Foco>(null);
  const desfechoRef = useRef<HTMLDivElement>(null);
  const editarRef = useRef<HTMLButtonElement>(null);
  const descartarRef = useRef<HTMLButtonElement>(null);
  const campoRef = useRef<HTMLTextAreaElement>(null);
  const idDiff = useId();
  const idEditor = useId();

  // O foco segue a ação: o desfecho depois de decidir, o campo ao editar, o
  // botão de editar ao cancelar e o Descartar quando o prompt mudou (o Aplicar,
  // que tinha o foco, some). O alvo aparece no mesmo desenho em que o foco é
  // pedido (a decisão e o editor mudam junto com ele).
  useEffect(() => {
    if (!foco) return;
    const alvo = foco === "desfecho" ? desfechoRef.current
      : foco === "editar" ? editarRef.current
      : foco === "descartar" ? descartarRef.current
      : campoRef.current;
    alvo?.focus();
    setFoco(null);
  }, [foco]);

  /** O que fazer com a resposta do banco, venha de Aplicar ou de Descartar. */
  const decidir = (r: ResultadoDaDecisao, sucesso: Decisao["tipo"]) => {
    const motivo: MotivoDaDecisao | null = "motivo" in r ? r.motivo : null;
    // Recusa que conta o que já aconteceu (aplicada ou descartada em outro
    // lugar): o card e a mensagem passam a mostrar isso, com a versão do banco.
    const tipo: Decisao["tipo"] | null = !motivo ? sucesso
      : motivo === "ja_aplicada" ? "aplicada"
      : motivo === "descartada" ? "descartada"
      : null;
    if (tipo) {
      setDecisao(tipo === "aplicada" ? { tipo, versao: r.versao ?? null } : { tipo });
      setEditando(false);
      setFoco("desfecho");
      atualizarProposta(id, { situacao: tipo });
      return;
    }
    if (motivo === "prompt_mudou") {
      setPromptMudou(true);
      setEditando(false);
      setFoco("descartar");
      return;
    }
    if (motivo) setAviso(TEXTO_DO_MOTIVO[motivo]);
  };

  const aplicar = async (editado?: string) => {
    if (ocupado) return;
    const chave = `aplicar:${id}`;
    setOcupado("aplicar");
    setAviso(null);
    acao.iniciar(chave);
    try {
      const r = await aplicarProposta.mutateAsync(editado === undefined ? { id } : { id, prompt: editado });
      decidir(r, "aplicada");
      // O cursor parado no Aplicar do campo segue (aplicada) ou fica com o aviso (recusada).
      controleDoShow?.registrarDecisao(id, r, "aplicar");
    } catch {
      toast.error("Não consegui aplicar agora. Confira a internet e tente de novo.");
    } finally {
      acao.terminar(chave);
      setOcupado(null);
    }
  };

  const descartar = async () => {
    if (ocupado) return;
    setOcupado("descartar");
    setAviso(null);
    try {
      const r = await descartarProposta.mutateAsync({ id });
      decidir(r, "descartada");
      controleDoShow?.registrarDecisao(id, r, "descartar");
    } catch {
      toast.error("Não consegui descartar agora. Confira a internet e tente de novo.");
    } finally {
      setOcupado(null);
    }
  };

  // O diff é calculado uma vez só, pelo prompt_base e o conteúdo: serve ao
  // trecho e ao "Ver prompt completo" (abrir o prompt não refaz a conta).
  const promptBase = proposta?.prompt_base;
  const promptProposto = proposta?.conteudo;
  const diff = useMemo(
    () => (promptBase != null ? diffDeLinhas(promptBase, promptProposto ?? "") : []),
    [promptBase, promptProposto],
  );

  // A decisão tomada aqui vale até a releitura do banco chegar.
  const mostrar = decisao?.tipo ?? situacao;
  const versaoAplicada = decisao?.tipo === "aplicada" && decisao.versao != null ? decisao.versao : proposta?.versao_aplicada ?? null;

  let conteudo;
  if (mostrar === "aplicada" && (decisao || proposta)) {
    conteudo = (
      <div ref={desfechoRef} tabIndex={-1} className={cx(s.card, s.desfecho)} data-testid="proposta-aplicada">
        <p className={s.desfechoTexto}>
          <span className={s.marca} aria-hidden="true"><Check size={14} strokeWidth={2.25} /></span>
          {versaoAplicada != null ? `Aplicada como versão ${versaoAplicada}.` : "Proposta aplicada."}
        </p>
        <p className={s.apoio}>
          <LinkDoCrm para={ABA.versoes} onNavegar={onNavegar} testId="proposta-ver-versoes">Ver na aba Versões</LinkDoCrm>. Dá para voltar por lá.
        </p>
      </div>
    );
  } else if (mostrar === "descartada") {
    conteudo = (
      <div ref={desfechoRef} tabIndex={-1} className={cx(s.card, s.desfecho)} data-testid="proposta-descartada">
        <p className={s.desfechoTexto}>Proposta descartada. Nada mudou na IA.</p>
      </div>
    );
  } else if (proposta === null) {
    conteudo = <div className={s.card} data-testid="proposta-card"><p className={s.apoio}>{TEXTO_DO_MOTIVO.nao_encontrada}</p></div>;
  } else if (erro) {
    // Leitura que falhou nunca prende o card: diz o que houve e deixa tentar de novo.
    conteudo = (
      <div className={s.card} data-testid="proposta-erro">
        <Aviso
          tom="erro" compacto
          acao={<Botao tamanho="compacto" variante="contorno" onClick={tentarDeNovo} data-testid="proposta-tentar-de-novo">Tentar de novo</Botao>}
        >
          Não consegui abrir a proposta.
        </Aviso>
      </div>
    );
  } else if (situacao === "gerando" && proposta) {
    conteudo = <Progresso inicio={inicioDaProposta(proposta, vistaEm)} />;
  } else if (situacao === "falhou" && proposta) {
    conteudo = (
      <div className={cx(s.card, s.desfecho)} data-testid="proposta-falhou">
        <p className={s.desfechoTexto}>
          <span className={cx(s.marca, s.alerta)} aria-hidden="true"><CircleAlert size={16} strokeWidth={2} /></span>
          Não consegui terminar a proposta.
        </p>
        {proposta.erro ? <p className={s.apoio}>{proposta.erro}</p> : null}
        <p className={s.apoio}>Peça de novo.</p>
      </div>
    );
  } else if (situacao !== "pendente" || !proposta || !completa) {
    conteudo = (
      <div className={cx(s.card, s.carregando)} data-testid="proposta-card">
        <p className={s.apoio}>Abrindo a proposta…</p>
      </div>
    );
  } else {
    conteudo = <Pendente {...{ proposta, aviso, promptMudou, ocupado, editando, texto, verPrompt, diff, idDiff, idEditor, onNavegar, editarRef, descartarRef, campoRef }}
      aoAplicar={() => void aplicar()}
      aoAplicarEditado={() => void aplicar(texto)}
      aoDescartar={() => void descartar()}
      // O diff fecha ao editar: cada tecla não redesenha o prompt inteiro.
      aoEditar={() => { setTexto(proposta.conteudo ?? ""); setAviso(null); setVerPrompt(false); setEditando(true); setFoco("campo"); }}
      aoCancelar={() => { setEditando(false); setAviso(null); setFoco("editar"); }}
      aoMudarTexto={setTexto}
      aoVerPrompt={() => setVerPrompt((v) => !v)}
    />;
  }

  return (
    <div data-testid="proposta">
      {/* Região fixa: o leitor de tela anuncia cada mudança de estado do card. */}
      <p className="sr-only" role="status" data-testid="proposta-estado">
        {textoDoEstado(mostrar, versaoAplicada, completa)}
      </p>
      {conteudo}
    </div>
  );
}

type PropsPendente = {
  proposta: PropostaAssistente;
  aviso: string | null;
  promptMudou: boolean;
  ocupado: "aplicar" | "descartar" | null;
  editando: boolean;
  texto: string;
  verPrompt: boolean;
  diff: LinhaDoDiff[];
  idDiff: string;
  idEditor: string;
  onNavegar: () => void;
  editarRef: RefObject<HTMLButtonElement>;
  descartarRef: RefObject<HTMLButtonElement>;
  campoRef: RefObject<HTMLTextAreaElement>;
  aoAplicar: () => void;
  aoAplicarEditado: () => void;
  aoDescartar: () => void;
  aoEditar: () => void;
  aoCancelar: () => void;
  aoMudarTexto: (t: string) => void;
  aoVerPrompt: () => void;
};

/** As linhas do diff. Memorizado: digitar no editor não redesenha o prompt inteiro. */
const DiffDoPrompt = memo(function DiffDoPrompt({ id, linhas }: { id: string; linhas: LinhaDoDiff[] }) {
  return (
    // Região rolável: focável para rolar pelo teclado.
    <div id={id} className={s.diff} tabIndex={0} role="region" aria-label="Prompt atual e proposto, linha a linha" data-testid="proposta-diff">
      {linhas.map((l, i) => (
        <div key={i} className={cx(s.linha, l.tipo === "novo" && s.novo, l.tipo === "removido" && s.removido)} data-tipo={l.tipo}>
          {sinal(l.tipo)}
          {l.texto || " "}
        </div>
      ))}
    </div>
  );
});

/** "+ ", "- " ou dois espaços: o sinal da linha, igual no diff completo e no trecho. */
const sinal = (tipo: LinhaDoDiff["tipo"]) => (tipo === "novo" ? "+ " : tipo === "removido" ? "- " : "  ");

/**
 * O trecho que muda: só as linhas mudadas e uma de cada lado, aberto sem
 * clique. Memorizado: digitar no editor não recalcula nem redesenha.
 */
const TrechoDoPrompt = memo(function TrechoDoPrompt({ itens, quantas }: { itens: ItemDoTrecho[]; quantas: number }) {
  return (
    <div className={s.secao}>
      <h4 className={s.secaoTitulo}>O trecho que muda</h4>
      <p className={s.apoio}>
        {quantas === 1 ? "Muda 1 linha do prompt." : `Muda ${quantas} linhas do prompt.`} O resto fica igual.
      </p>
      {/* Região rolável: focável para rolar pelo teclado. */}
      <div className={s.diff} tabIndex={0} role="region" aria-label="O trecho do prompt que muda" data-testid="proposta-trecho">
        {itens.map((l, i) => (l.tipo === "pulo" ? (
          <div key={i} className={s.pulo} data-testid="proposta-trecho-pulo">
            {l.quantas === 1 ? "1 linha igual" : `${l.quantas} linhas iguais`}
          </div>
        ) : (
          <div key={i} className={cx(s.linha, l.tipo === "novo" && s.novo, l.tipo === "removido" && s.removido)} data-tipo={l.tipo}>
            {sinal(l.tipo)}
            {l.texto || " "}
          </div>
        )))}
      </div>
    </div>
  );
});

function Pendente(p: PropsPendente) {
  const { proposta } = p;
  const mudancas = proposta.mudancas.slice(0, MAX_MUDANCAS);
  const { mover_para_conhecimento: mover, para_perfil_origem: origem, alertas } = proposta.sugestoes;
  const temMudanca = temMudancaParaAplicar(proposta);
  // Depois de prompt_mudou, aplicar não serve mais: só o Descartar fica.
  const podeAplicar = temMudanca && !p.promptMudou;
  const travado = p.ocupado !== null;
  const idConhecimento = useId();
  const idAlertas = useId();
  const avisarConhecimento = podeAplicar && mover.length > 0;
  const mostrarAlertas = podeAplicar && alertas.length > 0;
  // O Aplicar aponta para os avisos que a pessoa deve ler antes de clicar.
  const descricaoDoAplicar = [avisarConhecimento && idConhecimento, mostrarAlertas && idAlertas].filter(Boolean).join(" ") || undefined;
  // O trecho que muda sai do diff do pai, uma vez por proposta (não a cada tecla do editor).
  const { conteudo: proposto } = proposta;
  const { diff } = p;
  const trecho = useMemo(() => {
    if (proposto == null) return null;
    const quantas = linhasMudadas(diff);
    return quantas >= 1 && quantas <= LINHAS_DO_AJUSTE ? { itens: trechosDoDiff(diff, 1), quantas } : null;
  }, [diff, proposto]);

  return (
    <section className={s.card} aria-label="Proposta para a IA de atendimento" data-testid="proposta-card">
      <h3 className={s.titulo}>Proposta para a IA de atendimento</h3>
      {proposta.resumo ? <p className={s.resumo}>{proposta.resumo}</p> : null}

      {mudancas.length ? (
        <div className={s.secao}>
          <h4 className={s.secaoTitulo}>O que muda</h4>
          <ul className={s.lista} data-testid="proposta-mudancas">
            {mudancas.map((m, i) => (
              <li key={i} className={s.mudanca} data-testid="proposta-mudanca">
                <strong>{m.o_que}</strong>
                {m.por_que ? <span className={s.porQue}>{m.por_que}</span> : null}
                {m.evidencia ? <span className={s.evidencia}>Com base em: {m.evidencia}</span> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {mover.length || origem.length ? (
        <div className={s.secao} data-testid="proposta-fora">
          <h4 className={s.secaoTitulo}>Fora do prompt</h4>
          {mover.length ? (
            <div className={s.fora}>
              <p className={s.foraTitulo}>Para a base de conhecimento</p>
              <ListaSimples itens={mover} />
              {/* Logo depois dos itens, a que ele se refere. */}
              {avisarConhecimento ? (
                <div id={idConhecimento} data-testid="proposta-aviso-conhecimento">
                  <Aviso tom="atencao" compacto>
                    Leve os dados acima para a base de conhecimento antes de aplicar: o prompt novo não traz mais esses valores.
                  </Aviso>
                </div>
              ) : null}
              <LinkDoCrm para={ABA.conhecimento} onNavegar={p.onNavegar} testId="proposta-link-conhecimento">Abrir Conhecimento</LinkDoCrm>
            </div>
          ) : null}
          {origem.length ? (
            <div className={s.fora}>
              <p className={s.foraTitulo}>Para o perfil de cada origem</p>
              <ListaSimples itens={origem} />
              <LinkDoCrm para={ABA.origens} onNavegar={p.onNavegar} testId="proposta-link-origens">Abrir Por origem</LinkDoCrm>
            </div>
          ) : null}
        </div>
      ) : null}

      {proposta.perguntas.length ? (
        <div className={s.secao} data-testid="proposta-perguntas">
          <h4 className={s.secaoTitulo}>Antes de aplicar, me conte</h4>
          <ListaSimples itens={proposta.perguntas} />
        </div>
      ) : null}

      {proposta.o_que_testar.length ? (
        <div className={s.secao} data-testid="proposta-testar">
          <h4 className={s.secaoTitulo}>Para testar depois de aplicar</h4>
          <ListaSimples itens={proposta.o_que_testar} />
        </div>
      ) : null}

      {temMudanca && trecho && !p.editando ? <TrechoDoPrompt itens={trecho.itens} quantas={trecho.quantas} /> : null}

      {temMudanca ? (
        <div className={s.secao}>
          <button
            type="button" className={s.verPrompt} onClick={p.aoVerPrompt}
            aria-expanded={p.verPrompt} aria-controls={p.idDiff} data-testid="proposta-ver-prompt"
          >
            <ChevronDown size={16} strokeWidth={2} aria-hidden="true" className={cx(s.seta, p.verPrompt && s.aberta)} />
            Ver prompt completo
          </button>
          {p.verPrompt ? <DiffDoPrompt id={p.idDiff} linhas={p.diff} /> : null}
        </div>
      ) : (
        <p className={s.apoio} data-testid="proposta-sem-mudanca">O prompt já está bom. Não há mudança para aplicar.</p>
      )}

      {mostrarAlertas ? (
        <div id={idAlertas} data-testid="proposta-alertas">
          <Aviso tom="atencao" compacto>
            <p>Confira antes de aplicar: estas linhas novas trazem números, links ou contatos que não estavam no prompt nem na base.</p>
            <ul className={s.lista}>{alertas.map((l, i) => <li key={i}>{semMarcadorDeLista(l)}</li>)}</ul>
          </Aviso>
        </div>
      ) : null}

      {p.promptMudou ? (
        <div data-testid="proposta-prompt-mudou"><Aviso tom="erro" compacto>{TEXTO_DO_MOTIVO.prompt_mudou}</Aviso></div>
      ) : null}

      {p.aviso ? (
        <div data-testid="proposta-aviso"><Aviso tom="erro" compacto>{p.aviso}</Aviso></div>
      ) : null}

      {p.editando && podeAplicar ? (
        <div className={s.editor} data-testid="proposta-editor">
          <label htmlFor={p.idEditor} className={s.editorRotulo}>Texto do prompt</label>
          <textarea
            ref={p.campoRef}
            id={p.idEditor} className={s.editorCampo} value={p.texto} rows={12}
            onChange={(e) => p.aoMudarTexto(e.target.value)} disabled={travado}
            data-testid="proposta-editor-texto"
          />
          <div className={s.acoes}>
            <Botao tamanho="compacto" carregando={p.ocupado === "aplicar"} onClick={p.aoAplicarEditado} data-testid="proposta-aplicar-editado">
              Aplicar o texto editado
            </Botao>
            <Botao tamanho="compacto" variante="discreto" disabled={travado} onClick={p.aoCancelar} data-testid="proposta-cancelar">
              Cancelar
            </Botao>
          </div>
        </div>
      ) : (
        <div className={s.acoes}>
          {podeAplicar ? (
            <>
              <Botao
                tamanho="compacto" carregando={p.ocupado === "aplicar"} disabled={p.ocupado === "descartar"} onClick={p.aoAplicar}
                aria-describedby={descricaoDoAplicar} data-testid="proposta-aplicar"
              >
                Aplicar
              </Botao>
              <Botao ref={p.editarRef} tamanho="compacto" variante="contorno" disabled={travado} onClick={p.aoEditar} data-testid="proposta-editar">
                Editar antes de aplicar
              </Botao>
            </>
          ) : null}
          <Botao
            ref={p.descartarRef}
            tamanho="compacto" variante="discreto" carregando={p.ocupado === "descartar"} disabled={p.ocupado === "aplicar"}
            onClick={p.aoDescartar} data-testid="proposta-descartar"
          >
            Descartar
          </Botao>
        </div>
      )}
    </section>
  );
}
