import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Aviso } from "@/components/via/Aviso";
import { Botao } from "@/components/via/Botao";
import type { Classes } from "@/components/via/cx";
import { RequiredFieldsDialog } from "@/components/deals/RequiredFieldsDialog";
import {
  useDeal, useLossReasons, useMoveDealStage, useStages, useUpdateDeal,
  type LossReason, type PipelineStage,
} from "@/hooks/useDeals";
import { missingRequiredFields, parseRequiredFields } from "@/lib/required-fields";
import { Escolha } from "./Escolha";
import { useDepoisDaAcao } from "./useDepoisDaAcao";
import { TEXTO_ABRIR_NEGOCIO, rotaDoNegocio, type AcaoAplicada } from "./regras";
import estilos from "./SeuDia.module.css";

const s = estilos as Classes<
  "cartao" | "cartaoTitulo" | "cartaoTexto" | "cartaoAcoes" | "formulario" | "grupo" | "legenda" | "escolhas"
  | "agora" | "campo" | "rotulo" | "select"
>;

// Valores das escolhas que não são etapa. Não colidem com um id (uuid).
const GANHO = "__ganho__";
const PERDIDO = "__perdido__";
/** O motivo vazio: o Perdido grava loss_reason_id nulo, como no NegocioCompleto. */
const SEM_MOTIVO = "";

export const ERRO_AO_MOVER = "Não foi possível mover o negócio. Tente de novo.";
export const ERRO_AO_FECHAR = "Não foi possível atualizar o negócio. Tente de novo.";

export interface PropsDoCartaoEtapa {
  /** O rótulo da ação ("Mover etapa"): o título do cartão. */
  titulo: string;
  negocioId: string;
  funilId: string;
  etapaId: string;
  /** "Abrir o negócio", quando faltam campos da etapa: a rota da janela do negócio. */
  aoNavegar: (rota: string) => void;
  aoCancelar: () => void;
  /** Depois de gravar, deixar a nota e avisar. */
  aoConcluir: () => void;
}

/**
 * O cartão "Mover etapa" do Seu dia (spec, seção 1b), com as regras do
 * NegocioCompleto: as etapas do funil do negócio, os campos obrigatórios da
 * etapa, a probabilidade dela no mover, e Ganho e Perdido (com o motivo) pelo
 * useUpdateDeal. Quando faltam campos, depois do aviso, o "Abrir o negócio"
 * leva aonde eles se preenchem.
 */
export function CartaoEtapa({ titulo, negocioId, funilId, etapaId, aoNavegar, aoCancelar, aoConcluir }: PropsDoCartaoEtapa) {
  const id = useId();
  const { data: negocio, isLoading, error } = useDeal(negocioId);
  // O funil em que o negócio está agora: oferecer etapas de outro funil trocaria
  // o negócio de funil sem a pessoa perceber.
  const { data: etapas, isLoading: carregandoEtapas } = useStages(negocio?.stage?.pipeline_id ?? funilId);
  const { data: motivos } = useLossReasons();
  const mover = useMoveDealStage();
  const atualizar = useUpdateDeal();
  const depois = useDepoisDaAcao();

  const [escolha, setEscolha] = useState<string | null>(null);
  const [motivo, setMotivo] = useState(SEM_MOTIVO);
  const [bloqueio, setBloqueio] = useState<{ etapa: string; faltam: string[] } | null>(null);
  // A etapa que pediu campos: depois do aviso, o cartão oferece abrir o negócio.
  const [faltouPara, setFaltouPara] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  // Trava síncrona: dois cliques antes do React redesenhar gravariam duas vezes.
  const salvandoAgora = useRef(false);
  const cabecalho = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    cabecalho.current?.focus();
  }, []);

  const aplicar = async (ev: FormEvent) => {
    ev.preventDefault();
    if (!negocio || !escolha || salvandoAgora.current) return;
    setErro(null);

    let acao: AcaoAplicada;
    let gravar: () => Promise<unknown>;
    if (escolha === GANHO) {
      acao = { tipo: "ganho" };
      gravar = () => atualizar.mutateAsync({ id: negocio.id, status: "won", probability: 100 });
    } else if (escolha === PERDIDO) {
      acao = { tipo: "perdido" };
      gravar = () =>
        atualizar.mutateAsync({
          id: negocio.id,
          status: "lost",
          probability: 0,
          loss_reason_id: motivo === SEM_MOTIVO ? null : motivo,
        });
    } else {
      const etapa = etapas?.find((e) => e.id === escolha);
      if (!etapa) return;
      // A mesma regra do Kanban e do NegocioCompleto: a etapa pode exigir campos preenchidos.
      const faltam = missingRequiredFields(parseRequiredFields(etapa.required_fields), negocio);
      if (faltam.length > 0) {
        setBloqueio({ etapa: etapa.name, faltam });
        setFaltouPara(etapa.name);
        return;
      }
      acao = { tipo: "etapa", etapa: etapa.name };
      // Avançar de etapa leva a probabilidade da etapa, como no Kanban.
      // Com a etapa de onde sai, só as duas colunas do quadro são lidas de novo, e não todas.
      gravar = () =>
        mover.mutateAsync({ id: negocio.id, stageId: etapa.id, probability: etapa.win_probability, deEtapa: negocio.stage_id });
    }

    salvandoAgora.current = true;
    setSalvando(true);
    try {
      await gravar();
    } catch {
      setErro(acao.tipo === "etapa" ? ERRO_AO_MOVER : ERRO_AO_FECHAR);
      salvandoAgora.current = false;
      setSalvando(false);
      return;
    }
    await depois({ acao, negocioId: negocio.id, contatoId: negocio.contact_id });
    salvandoAgora.current = false;
    setSalvando(false);
    aoConcluir();
  };

  // Outra escolha: o aviso dos campos era da etapa de antes.
  const escolher = (nova: string) => {
    setEscolha(nova);
    setFaltouPara(null);
  };

  // Esc fecha só o cartão. O do aviso dos campos já chega usado (o diálogo fecha a si mesmo),
  // e o painel em volta também respeita a tecla já usada.
  const tecla = (ev: KeyboardEvent<HTMLDivElement>) => {
    if (ev.key !== "Escape" || ev.defaultPrevented) return;
    ev.preventDefault();
    aoCancelar();
  };

  // A raiz e o título são os mesmos em todo estado: o foco do título não se perde
  // quando o negócio chega.
  return (
    <div
      className={s.cartao}
      role="group"
      aria-labelledby={`${id}-titulo`}
      data-testid="seu-dia-cartao-etapa"
      onKeyDown={tecla}
    >
      <h5 id={`${id}-titulo`} ref={cabecalho} tabIndex={-1} className={s.cartaoTitulo}>
        {titulo}
      </h5>
      {isLoading || (carregandoEtapas && !etapas) ? (
        <SemEscolha texto="Carregando o negócio…" aoFechar={aoCancelar} />
      ) : error ? (
        <SemEscolha texto="Não foi possível abrir o negócio. Tente de novo em instantes." erro aoFechar={aoCancelar} />
      ) : !negocio ? (
        <SemEscolha texto="Este negócio não existe mais." aoFechar={aoCancelar} />
      ) : negocio.status !== "open" ? (
        <SemEscolha texto="Este negócio já foi fechado." aoFechar={aoCancelar} />
      ) : (
        <Formulario
          idBase={id}
          etapas={etapas ?? []}
          atual={negocio.stage_id ?? etapaId}
          motivos={motivos ?? []}
          escolha={escolha}
          aoEscolher={escolher}
          motivo={motivo}
          aoMudarMotivo={setMotivo}
          erro={erro}
          // Depois do aviso: com o diálogo aberto, ele já diz o que falta.
          faltouPara={bloqueio ? null : faltouPara}
          aoAbrirNegocio={() => aoNavegar(rotaDoNegocio(negocio.id))}
          salvando={salvando}
          aoAplicar={(ev) => void aplicar(ev)}
          aoCancelar={aoCancelar}
        />
      )}
      <RequiredFieldsDialog
        open={!!bloqueio}
        onOpenChange={(aberto) => !aberto && setBloqueio(null)}
        stageName={bloqueio?.etapa ?? ""}
        missing={bloqueio?.faltam ?? []}
      />
    </div>
  );
}

/** Sem o que escolher (carregando, sumido, com erro ou já fechado): o texto e o Fechar. */
function SemEscolha({ texto, erro = false, aoFechar }: { texto: string; erro?: boolean; aoFechar: () => void }) {
  return (
    <>
      {erro ? (
        <Aviso tom="erro" compacto>
          {texto}
        </Aviso>
      ) : (
        <p className={s.cartaoTexto} role="status">
          {texto}
        </p>
      )}
      <div className={s.cartaoAcoes}>
        <Botao variante="discreto" onClick={aoFechar} data-testid="seu-dia-etapa-cancelar">
          Fechar
        </Botao>
      </div>
    </>
  );
}

function Formulario({
  idBase, etapas, atual, motivos, escolha, aoEscolher, motivo, aoMudarMotivo, erro, faltouPara, aoAbrirNegocio, salvando,
  aoAplicar, aoCancelar,
}: {
  idBase: string;
  etapas: PipelineStage[];
  atual: string;
  motivos: LossReason[];
  escolha: string | null;
  aoEscolher: (escolha: string) => void;
  motivo: string;
  aoMudarMotivo: (motivo: string) => void;
  erro: string | null;
  /** A etapa que pediu campos que o negócio não tem. */
  faltouPara: string | null;
  aoAbrirNegocio: () => void;
  salvando: boolean;
  aoAplicar: (ev: FormEvent) => void;
  aoCancelar: () => void;
}) {
  const grupo = `${idBase}-destino`;
  const rotuloDoBotao = escolha === GANHO ? "Marcar como ganho" : escolha === PERDIDO ? "Marcar como perdido" : "Mover";
  return (
    <form className={s.formulario} onSubmit={aoAplicar} noValidate>
      <fieldset className={s.grupo}>
        <legend className={s.legenda}>Mover para</legend>
        <div className={s.escolhas}>
          {etapas.map((etapa) => (
            <Escolha
              key={etapa.id}
              tipo="radio"
              nome={grupo}
              valor={etapa.id}
              marcado={escolha === etapa.id}
              // A etapa de agora aparece para orientar: mover para ela não muda nada.
              desabilitado={etapa.id === atual}
              aoMudar={(marcado) => marcado && aoEscolher(etapa.id)}
              testId="seu-dia-etapa-opcao"
            >
              {etapa.name}
              {etapa.id === atual ? <span className={s.agora}> (agora)</span> : null}
            </Escolha>
          ))}
        </div>
        <div className={s.escolhas}>
          <Escolha
            tipo="radio"
            nome={grupo}
            valor={GANHO}
            marcado={escolha === GANHO}
            aoMudar={(marcado) => marcado && aoEscolher(GANHO)}
            testId="seu-dia-etapa-ganho"
          >
            Ganho
          </Escolha>
          <Escolha
            tipo="radio"
            nome={grupo}
            valor={PERDIDO}
            marcado={escolha === PERDIDO}
            aoMudar={(marcado) => marcado && aoEscolher(PERDIDO)}
            testId="seu-dia-etapa-perdido"
          >
            Perdido
          </Escolha>
        </div>
      </fieldset>
      {escolha === PERDIDO ? (
        <div className={s.campo}>
          <label htmlFor={`${idBase}-motivo`} className={s.rotulo}>
            Motivo da perda
          </label>
          <select
            id={`${idBase}-motivo`}
            className={s.select}
            value={motivo}
            onChange={(e) => aoMudarMotivo(e.target.value)}
            data-testid="seu-dia-etapa-motivo"
          >
            <option value={SEM_MOTIVO}>Sem motivo específico</option>
            {motivos.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      {erro ? (
        <Aviso tom="erro" compacto>
          {erro}
        </Aviso>
      ) : null}
      {faltouPara ? (
        <Aviso
          tom="atencao"
          compacto
          acao={
            <Botao variante="contorno" onClick={aoAbrirNegocio} data-testid="seu-dia-etapa-abrir-negocio">
              {TEXTO_ABRIR_NEGOCIO}
            </Botao>
          }
        >
          <span data-testid="seu-dia-etapa-faltam">Faltam campos para mover para {faltouPara}.</span>
        </Aviso>
      ) : null}
      <div className={s.cartaoAcoes}>
        <Botao type="submit" carregando={salvando} disabled={!escolha} data-testid="seu-dia-etapa-aplicar">
          {rotuloDoBotao}
        </Botao>
        <Botao variante="discreto" onClick={aoCancelar} data-testid="seu-dia-etapa-cancelar">
          Cancelar
        </Botao>
      </div>
    </form>
  );
}
