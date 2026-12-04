import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@/hooks/useAuth";
import { useOrgId } from "@/hooks/useOrgId";
import {
  acrescentarMotivosDePerda,
  lossReasonsForSector,
  pipelineForSector,
  useApplyPipeline,
  useOrganization,
  useSaveSetupStep,
  useSetupProgress,
} from "@/hooks/useSetup";
import {
  MSG_MODELO_SEM_ORGANIZACAO,
  textoDoErroAoGuardarModelo,
  useFunilAtual,
  useGuardarModeloDoCRM,
  useModeloDoCRM,
} from "@/hooks/useModeloDoCRM";
import { fecharModelo, funilDaPrevia, mesmasEtapas } from "@/lib/modeloDoCRM";
import { Botao, Esqueleto, movimentoReduzido, useVooSimbolo } from "@/components/via";
import { PlanejadorDoCRM, type ResultadoDoPlanejador } from "@/components/modelo/PlanejadorDoCRM";
import { etapaFechada } from "@/components/setup/conversa/roteiro";
import { MARCA_DO_MODELO, funilDasMarcas } from "@/components/setup/dados/marcas";
import { focoSemDono } from "@/components/setup/foco";
import s from "./TelaModelo.module.css";

export interface PropsTelaModelo {
  /** O modelo foi aprovado (ou a pessoa seguiu para ajustar depois): o onboarding segue. */
  onPronto: () => void;
  /**
   * O "Aprovar" começou (true) ou terminou (false, também no erro) de gravar: o
   * fluxo não troca de fase no meio da gravação.
   */
  aoGravar?: (gravando: boolean) => void;
}

/** Só o último passo falhou: o funil e o modelo já estão no banco. */
const ERRO_AO_CONCLUIR = "O seu CRM foi guardado, mas não consegui concluir este passo. Tente de novo.";
const ERRO_AO_ABRIR = "Não consegui abrir o seu CRM agora. Confira a sua internet e tente de novo.";
const SEGUIR_DEPOIS = "Seguir e ajustar depois";
const ID_TENTAR = "modelo-tentar-de-novo";

/** O setor gravado pode ser "outro:<descrição>": para o funil e os motivos de perda, vale "outro". */
function setorDoFunil(setor: string | null | undefined): string | null {
  if (!setor) return null;
  return setor.startsWith("outro:") ? "outro" : setor;
}

/**
 * O passo "Seu CRM" do onboarding: para que a empresa usa o CRM, a prévia do
 * modelo ("O seu CRM vai ficar assim") e a aprovação. Quem desenha as vistas é
 * o `PlanejadorDoCRM`; esta tela lê o que ele precisa e grava o aprovado: o
 * funil quando ele mudou (senão só os motivos de perda do setor), o modelo na
 * organização e a etapa `pipeline` com a marca `modelo`.
 */
export function TelaModelo({ onPronto, aoGravar }: PropsTelaModelo) {
  const { user } = useAuth();
  const orgId = useOrgId();
  const organizacao = useOrganization();
  const progresso = useSetupProgress();
  const { modelo, carregando: carregandoModelo } = useModeloDoCRM();
  const funilAtual = useFunilAtual();
  const guardarModelo = useGuardarModeloDoCRM();
  const aplicarFunil = useApplyPipeline();
  const salvarEtapa = useSaveSetupStep();

  const secaoRef = useRef<HTMLElement>(null);
  const [guardando, setGuardando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  // Refs travam no mesmo render: dois cliques em "Aprovar" não gravam duas vezes,
  // e o onboarding segue uma vez só (aprovar e "Seguir e ajustar depois" juntos).
  const gravandoRef = useRef(false);
  const prontoRef = useRef(false);

  const pronto = useCallback(() => {
    if (prontoRef.current) return;
    prontoRef.current = true;
    onPronto();
  }, [onPronto]);

  /* ---------- chegada: o símbolo que veio voando da conversa sai de cena ---------- */
  const voo = useVooSimbolo();
  const vooRef = useRef(voo);
  vooRef.current = voo;
  useEffect(() => {
    const v = vooRef.current;
    if (!v.ativo) return;
    if (movimentoReduzido()) v.soltar();
    else v.soltar({ desvanecer: true });
  }, []);

  /* ---------- o que o planejador lê ao abrir ---------- */
  const org = organizacao.data;
  const setor = org?.business_sector ?? null;
  const setorFunil = setorDoFunil(setor);
  const feitos = progresso.data?.completed_steps;
  const jaTratado =
    modelo !== null || etapaFechada(feitos ?? [], "pipeline") || funilDasMarcas(feitos) !== null;

  const funil = useMemo(
    () =>
      funilDaPrevia({
        etapasDoSetor: pipelineForSector(setorFunil),
        etapasAtuais: funilAtual.etapas,
        negocios: funilAtual.negocios,
        jaTratado,
      }),
    [setorFunil, funilAtual.etapas, funilAtual.negocios, jaTratado],
  );

  const lendo = organizacao.isLoading || progresso.isLoading || carregandoModelo || funilAtual.carregando;
  // O planejador lê `inicial` e `funil` só ao abrir. Depois de aberto não volta
  // à espera: a releitura que vem depois de gravar não pode fechá-lo no meio.
  const [abriu, setAbriu] = useState(false);
  const mostrarPlanejador = abriu || (!lendo && !funilAtual.erro);
  const erroDeLeitura = !mostrarPlanejador && funilAtual.erro;
  useEffect(() => {
    if (mostrarPlanejador && !abriu) setAbriu(true);
  }, [mostrarPlanejador, abriu]);

  // Quem esperou a leitura perdeu o foco que o FluxoSetup dá ao título da fase
  // (ele procura o <h1> logo na troca). Quando o título chega, o foco vai para
  // ele; no erro de leitura, para o "Tentar de novo". Só se ninguém focou nada.
  const esperou = useRef(false);
  if (!mostrarPlanejador) esperou.current = true;
  useEffect(() => {
    if (!esperou.current || (!mostrarPlanejador && !erroDeLeitura)) return;
    const id = setTimeout(() => {
      if (!focoSemDono(secaoRef.current)) return;
      if (erroDeLeitura) {
        document.getElementById(ID_TENTAR)?.focus({ preventScroll: true });
        return;
      }
      esperou.current = false;
      const titulo = secaoRef.current?.querySelector<HTMLElement>("h1");
      if (!titulo) return;
      if (!titulo.hasAttribute("tabindex")) titulo.setAttribute("tabindex", "-1");
      titulo.focus({ preventScroll: true });
    }, 120);
    return () => clearTimeout(id);
  }, [mostrarPlanejador, erroDeLeitura]);

  /* ---------- aprovar: o funil (ou só os motivos), o modelo e a etapa, nesta ordem ---------- */
  // O modelo vai depois do funil: aplicar o funil apaga e insere e pode parar no
  // meio. Assim, "a organização tem `crm_model`" garante que o funil já foi
  // tratado (é o que o `jaTratado` acima e a conversa da atendente supõem).
  const aprovar = async ({ rascunho, etapas }: ResultadoDoPlanejador) => {
    if (gravandoRef.current || prontoRef.current) return;
    gravandoRef.current = true;
    aoGravar?.(true);
    setGuardando(true);
    setErro(null);
    let crmGuardado = false;
    try {
      // Fechado antes de gravar: um rascunho inválido falha antes de mexer no banco.
      const fechado = fecharModelo(rascunho, user?.id ?? null);
      const motivos = lossReasonsForSector(setorFunil);
      // Reaplicar etapas iguais apagaria e recriaria as etapas à toa: aí só
      // entram os motivos de perda que faltam. Sem etapa no banco, sempre aplica.
      if (etapas !== null && !mesmasEtapas(etapas, funilAtual.etapas)) {
        await aplicarFunil.mutateAsync({ stages: etapas, lossReasons: motivos });
      } else {
        if (!orgId) throw new Error(MSG_MODELO_SEM_ORGANIZACAO);
        await acrescentarMotivosDePerda(orgId, motivos);
      }
      await guardarModelo.mutateAsync(fechado);
      crmGuardado = true;
      await salvarEtapa.mutateAsync({ step: "pipeline", marcas: [MARCA_DO_MODELO] });
      // `guardando` fica ligado: a fase sai de cena e os botões não voltam a valer.
      pronto();
    } catch (falha) {
      // Os três passos aguentam repetição: tentar de novo refaz desde o primeiro.
      setErro(crmGuardado ? ERRO_AO_CONCLUIR : textoDoErroAoGuardarModelo(falha));
      setGuardando(false);
    } finally {
      gravandoRef.current = false;
      aoGravar?.(false);
    }
  };

  return (
    <section ref={secaoRef} data-identidade="via" data-testid="tela-modelo" className={s.secao}>
      <div className={s.pagina}>
        {mostrarPlanejador ? (
          <PlanejadorDoCRM
            setor={setor}
            empresa={org?.name ?? null}
            inicial={modelo}
            funil={funil}
            lugar="onboarding"
            guardando={guardando}
            erro={erro}
            onAprovar={(r) => void aprovar(r)}
            saidaDoErro={erro ? { rotulo: SEGUIR_DEPOIS, onClick: pronto } : undefined}
          />
        ) : null}

        {!mostrarPlanejador && !erroDeLeitura ? (
          <div className={s.espera} data-testid="modelo-carregando" aria-busy="true">
            <Esqueleto forma="bloco" largura={88} altura={30} raio="pilula" rotulo="Abrindo o seu CRM" />
            <Esqueleto largura="min(100%, 28rem)" altura={36} />
            <Esqueleto largura="min(100%, 22rem)" />
            <div className={s.esperaCartao}>
              <Esqueleto forma="bloco" largura="100%" altura={360} raio="card" />
            </div>
          </div>
        ) : null}

        {/* Erro ao abrir. A região viva existe antes do texto, para o leitor de tela anunciar. */}
        {!abriu ? (
          <div className={s.erro} data-visivel={erroDeLeitura || undefined}>
            <div aria-live="assertive" aria-atomic="true">
              {erroDeLeitura ? (
                <p className={s.erroTexto} data-testid="modelo-erro-ao-abrir">
                  {ERRO_AO_ABRIR}
                </p>
              ) : null}
            </div>
            {erroDeLeitura ? (
              <div className={s.erroAcoes}>
                <Botao id={ID_TENTAR} onClick={funilAtual.reler} data-testid={ID_TENTAR}>
                  Tentar de novo
                </Botao>
                <Botao variante="contorno" onClick={pronto} data-testid="modelo-seguir-sem-guardar">
                  {SEGUIR_DEPOIS}
                </Botao>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </section>
  );
}
