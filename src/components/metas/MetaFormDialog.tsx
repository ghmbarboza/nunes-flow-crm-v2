import { useState } from "react";
import { toast } from "sonner";
import { Botao, Campo, CampoDeEscolha, MensagemCampo, type Classes } from "@/components/via";
import { classesCampo } from "@/components/via/Campo";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { SeletorPeriodo } from "@/components/metas/SeletorPeriodo";
import {
  ASSIGN_INDIVIDUAL, ASSIGN_TEAM, useOrigensDeLead, useSaveSalesGoal, type MetaComProgresso,
} from "@/hooks/useSalesGoals";
import { useOrgMembers } from "@/hooks/useOrgMembers";
import { usePipelines } from "@/hooks/usePipelines";
import {
  METRICAS, TIPOS_ATIVIDADE, definicaoDaMetrica, type FiltrosMeta, type Metrica, type Periodo, type TipoPeriodo,
} from "@/lib/metas";
import { TODOS_OS_RESPONSAVEIS, oQueBate } from "./filtroDaTela";
import estilos from "./Metas.module.css";

const s = estilos as Classes<"formulario" | "tipos" | "gradeTipos" | "tipo">;

const TIME = "__time__";
const TODOS = "__todos__";
const GRUPOS = ["Vendas", "Leads e atividades", "Conversão", "Atendimento"] as const;
const TIPOS_PADRAO = ["call", "meeting", "email", "task"];

// Quais filtros fazem sentido para cada métrica.
const USA_FUNIL: Metrica[] = ["revenue", "deals", "deals_created", "avg_ticket", "min_deal_value", "conversion_rate", "lead_to_deal"];
const USA_ORIGEM: Metrica[] = [...USA_FUNIL, "contacts"];

const UNIDADE_DO_ALVO = { moeda: "R$", quantidade: "quantidade", percentual: "%", horas: "horas" } as const;

type Erros = Partial<Record<"alvo" | "periodo" | "valorMinimo" | "tipos", string>>;

interface Props {
  /** Meta em edição; null cria uma nova. */
  meta: MetaComProgresso | null;
  /** O período aberto na tela: sugestão para a meta nova e base do aviso de "não aparece". */
  periodoDaTela: Periodo;
  /** O filtro de responsável da tela: todos, o time ou o id da pessoa. */
  responsavelDaTela: string;
  onClose: () => void;
}

/** O responsável que a meta nova sugere: o do filtro, quando o filtro é o time ou uma pessoa. */
function responsavelSugerido(filtro: string): string {
  if (filtro === TODOS_OS_RESPONSAVEIS || filtro === ASSIGN_TEAM) return TIME;
  return filtro;
}

/** O que diz por que a meta salva não aparece na tela: só a parte que não bate. */
function porQueNaoAparece(bate: { periodo: boolean; responsavel: boolean }): string | null {
  if (!bate.periodo && !bate.responsavel) return "Ela é de outro período e de outro responsável.";
  if (!bate.periodo) return "Ela é de outro período.";
  if (!bate.responsavel) return "Ela é de outro responsável.";
  return null;
}

/**
 * Cria ou edita uma meta. Montado só enquanto aberto: cada abertura parte da meta.
 * Sem aviso de sucesso: o cartão que aparece ou muda já é o retorno. O aviso fica só
 * quando a meta salva não aparece com o período e o responsável escolhidos na tela.
 */
export function MetaFormDialog({ meta, periodoDaTela, responsavelDaTela, onClose }: Props) {
  const salvar = useSaveSalesGoal();
  const { data: membros } = useOrgMembers();
  const { data: funis } = usePipelines();
  const { data: origens } = useOrigensDeLead();

  const filtrosIniciais = meta?.filtros ?? {};
  const [nome, setNome] = useState(meta?.name ?? "");
  const [metrica, setMetrica] = useState<Metrica>((meta?.goal_type as Metrica) ?? "revenue");
  const [responsavel, setResponsavel] = useState(
    meta
      ? meta.assign_type === ASSIGN_INDIVIDUAL && meta.user_id ? meta.user_id : TIME
      : responsavelSugerido(responsavelDaTela),
  );
  const [periodo, setPeriodo] = useState<Periodo>(
    meta ? { tipo: meta.period_kind as TipoPeriodo, inicio: meta.period_start, fim: meta.period_end } : periodoDaTela,
  );
  const [alvo, setAlvo] = useState(meta ? String(meta.target_value) : "");
  const [funil, setFunil] = useState(filtrosIniciais.pipeline_id ?? TODOS);
  const [origem, setOrigem] = useState(filtrosIniciais.origem ?? TODOS);
  const [valorMinimo, setValorMinimo] = useState(filtrosIniciais.valor_minimo ? String(filtrosIniciais.valor_minimo) : "");
  const [tiposAtividade, setTiposAtividade] = useState<string[]>(filtrosIniciais.tipos_atividade ?? TIPOS_PADRAO);
  const [erros, setErros] = useState<Erros>({});

  const definicao = definicaoDaMetrica(metrica)!;
  // Mexeu no campo, o erro dele sai.
  const limpar = (campo: keyof Erros) => setErros((e) => (e[campo] ? { ...e, [campo]: undefined } : e));
  const alternarTipo = (tipo: string, marcado: boolean) => {
    limpar("tipos");
    setTiposAtividade((atual) => (marcado ? [...atual, tipo] : atual.filter((t) => t !== tipo)));
  };

  const validar = (valorAlvo: number): Erros => {
    const novos: Erros = {};
    if (!Number.isFinite(valorAlvo) || valorAlvo <= 0) novos.alvo = "Informe o valor da meta.";
    else if (definicao.unidade === "percentual" && valorAlvo > 100) novos.alvo = "Uma taxa vai de 0 a 100%.";
    // A tela não deixa o fim antes do início (SeletorPeriodo), mas uma meta antiga do banco
    // pode vir assim: a regra fica para ela não ser salva de novo desse jeito.
    if (periodo.fim < periodo.inicio) novos.periodo = "O fim do período vem antes do início.";
    if (metrica === "min_deal_value" && !(Number(valorMinimo) > 0)) novos.valorMinimo = "Informe o valor mínimo do negócio.";
    if (metrica === "activities" && tiposAtividade.length === 0) novos.tipos = "Escolha ao menos um tipo de atividade.";
    return novos;
  };

  const handleSalvar = async () => {
    const valorAlvo = Number(alvo.replace(",", "."));
    const novos = validar(valorAlvo);
    setErros(novos);
    if (Object.keys(novos).length > 0) return;

    const filtros: FiltrosMeta = {
      ...(USA_FUNIL.includes(metrica) && funil !== TODOS ? { pipeline_id: funil } : {}),
      ...(USA_ORIGEM.includes(metrica) && origem !== TODOS ? { origem } : {}),
      ...(metrica === "min_deal_value" ? { valor_minimo: Number(valorMinimo) } : {}),
      ...(metrica === "activities" ? { tipos_atividade: tiposAtividade } : {}),
    };
    const assign_type = responsavel === TIME ? ASSIGN_TEAM : ASSIGN_INDIVIDUAL;
    const user_id = responsavel === TIME ? null : responsavel;
    try {
      await salvar.mutateAsync({
        id: meta?.id,
        name: nome,
        goal_type: metrica,
        assign_type,
        user_id,
        target_value: valorAlvo,
        period_kind: periodo.tipo,
        period_start: periodo.inicio,
        period_end: periodo.fim,
        filters: filtros,
      });
    } catch (e) {
      // A janela fica aberta com o que foi digitado: é só tentar de novo.
      toast.error(e instanceof Error ? e.message : "Não foi possível salvar a meta.");
      return;
    }
    const naoAparece = porQueNaoAparece(
      oQueBate({ assign_type, user_id, period_start: periodo.inicio, period_end: periodo.fim }, periodoDaTela, responsavelDaTela),
    );
    if (naoAparece) toast.success(`${meta ? "Meta salva." : "Meta criada."} ${naoAparece}`);
    onClose();
  };

  const usaFunil = USA_FUNIL.includes(metrica) && (funis?.length ?? 0) > 1;
  const usaOrigem = USA_ORIGEM.includes(metrica) && (origens?.length ?? 0) > 0;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90dvh] max-w-lg overflow-y-auto" data-testid="meta-dialog">
        <DialogHeader>
          <DialogTitle>{meta ? "Editar meta" : "Nova meta"}</DialogTitle>
          <DialogDescription>O realizado é calculado sozinho, com os dados do período da meta.</DialogDescription>
        </DialogHeader>

        <div className={s.formulario}>
          <Campo
            id="meta-nome"
            rotulo="Nome (opcional)"
            value={nome}
            maxLength={80}
            onChange={(e) => setNome(e.target.value)}
            placeholder="Ex.: Receita do time comercial"
            autoComplete="off"
            data-testid="meta-nome"
          />

          <CampoDeEscolha id="meta-metrica" rotulo="O que medir" dica={definicao.descricao}>
            <Select
              value={metrica}
              onValueChange={(v) => {
                setMetrica(v as Metrica);
                setErros((e) => ({ ...e, alvo: undefined, valorMinimo: undefined, tipos: undefined }));
              }}
            >
              <SelectTrigger
                id="meta-metrica"
                className={classesCampo.gatilho}
                aria-describedby="meta-metrica-dica"
                data-testid="meta-metrica"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {GRUPOS.map((grupo) => (
                  <SelectGroup key={grupo}>
                    <SelectLabel>{grupo}</SelectLabel>
                    {METRICAS.filter((m) => m.grupo === grupo).map((m) => <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>)}
                  </SelectGroup>
                ))}
              </SelectContent>
            </Select>
          </CampoDeEscolha>

          {metrica === "min_deal_value" && (
            <Campo
              id="meta-valor-minimo"
              rotulo="Valor mínimo do negócio (R$)"
              type="number"
              inputMode="decimal"
              min="0"
              largura="curta"
              value={valorMinimo}
              erro={erros.valorMinimo}
              onChange={(e) => {
                limpar("valorMinimo");
                setValorMinimo(e.target.value);
              }}
            />
          )}

          {metrica === "activities" && (
            <fieldset className={s.tipos} aria-describedby={erros.tipos ? "meta-tipos-erro" : undefined}>
              <legend className={classesCampo.rotulo}>Tipos de atividade que contam</legend>
              <div className={s.gradeTipos}>
                {TIPOS_ATIVIDADE.map((t) => (
                  <label key={t.value} className={s.tipo}>
                    <Checkbox checked={tiposAtividade.includes(t.value)} onCheckedChange={(v) => alternarTipo(t.value, v === true)} />
                    {t.label}
                  </label>
                ))}
              </div>
              <MensagemCampo id="meta-tipos" erro={erros.tipos} />
            </fieldset>
          )}

          <CampoDeEscolha id="meta-responsavel" rotulo="Responsável">
            <Select value={responsavel} onValueChange={setResponsavel}>
              <SelectTrigger id="meta-responsavel" className={classesCampo.gatilho} data-testid="meta-responsavel">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={TIME}>Time inteiro</SelectItem>
                {(membros ?? []).map((m) => <SelectItem key={m.id} value={m.id}>{m.full_name}</SelectItem>)}
              </SelectContent>
            </Select>
          </CampoDeEscolha>

          <SeletorPeriodo
            modo="janela"
            valor={periodo}
            onChange={(p) => {
              limpar("periodo");
              setPeriodo(p);
            }}
            testIdPrefix="meta-periodo"
            erro={erros.periodo}
          />

          {usaFunil && (
            <CampoDeEscolha id="meta-funil" rotulo="Funil">
              <Select value={funil} onValueChange={setFunil}>
                <SelectTrigger id="meta-funil" className={classesCampo.gatilho} data-testid="meta-funil">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={TODOS}>Todos os funis</SelectItem>
                  {(funis ?? []).map((f) => <SelectItem key={f.id} value={f.id}>{f.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </CampoDeEscolha>
          )}

          {usaOrigem && (
            <CampoDeEscolha id="meta-origem" rotulo="Origem do lead">
              <Select value={origem} onValueChange={setOrigem}>
                <SelectTrigger id="meta-origem" className={classesCampo.gatilho} data-testid="meta-origem">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={TODOS}>Todas as origens</SelectItem>
                  {(origens ?? []).map((o) => <SelectItem key={o} value={o}>{o}</SelectItem>)}
                </SelectContent>
              </Select>
            </CampoDeEscolha>
          )}

          <Campo
            id="meta-alvo"
            rotulo={`${definicao.menorEMelhor ? "Máximo aceitável" : "Meta"} (${UNIDADE_DO_ALVO[definicao.unidade]})`}
            type="number"
            inputMode="decimal"
            min="0"
            step="any"
            largura="curta"
            value={alvo}
            erro={erros.alvo}
            onChange={(e) => {
              limpar("alvo");
              setAlvo(e.target.value);
            }}
            data-testid="meta-alvo"
          />
        </div>

        <DialogFooter className="gap-2">
          <Botao variante="contorno" onClick={onClose}>Cancelar</Botao>
          <Botao onClick={() => void handleSalvar()} carregando={salvar.isPending} data-testid="meta-salvar">
            {meta ? "Salvar" : "Criar meta"}
          </Botao>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
