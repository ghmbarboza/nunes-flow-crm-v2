import { useRef, useState } from "react";
import { toast } from "sonner";
import { RefreshCw, Sparkles } from "lucide-react";
import { Aviso, Botao } from "@/components/via";
import { classesCampo } from "@/components/via/Campo";
import { Checkbox } from "@/components/ui/checkbox";
import { useOrganization } from "@/hooks/useSetup";
import { useFollowupConfig, useFollowupSteps } from "@/hooks/useFollowup";
import {
  BLOCO_LABELS, selecionarTudo, useApplyStarterKit, useGenerateStarterKit, type BlocoKit, type KitInicial, type SelecaoKit,
} from "@/hooks/useStarterKit";
import { s } from "./primeiros-passos/estilos";
import { situacaoDoFollowup, type SituacaoDoFollowup } from "./primeiros-passos/followupDoKit";

/** Os nomes dos blocos na tela. */
const ROTULOS: Record<BlocoKit, string> = BLOCO_LABELS;

/** O aviso do follow-up marcado por cima de um que já existe (como a Biblioteca avisa). */
function AvisoDoFollowup({ situacao }: { situacao: Exclude<SituacaoDoFollowup, "nao"> }) {
  return (
    <div data-testid="kit-aviso-followup">
      <Aviso tom="atencao" compacto titulo="Este follow-up substitui o atual.">
        {situacao === "sim"
          ? "Você já tem um follow-up montado em Automações › Cadências. Aplicar troca os passos de hoje pelos do kit e desliga a cadência atual até você ligar de novo."
          : "Não deu para conferir se já existe um follow-up. Se existir, aplicar troca os passos de hoje pelos do kit e desliga a cadência atual."}
      </Aviso>
    </div>
  );
}

/** O erro ao montar: na vista sem kit e na do kit, onde fica o "Montar de novo". */
function ErroAoMontar({ texto }: { texto: string }) {
  return (
    <div data-testid="kit-inicial-erro">
      <Aviso tom="erro" compacto>{texto}</Aviso>
    </div>
  );
}

/**
 * Configurações › Primeiros passos › Kit inicial (`#kit`).
 *
 * A IA monta automações, follow-up, sequências e modelos a partir do perfil
 * da empresa; a pessoa desmarca o que não quer e aplica. Morava dentro do
 * onboarding; saiu de lá para a conversa ficar em três perguntas, e a
 * conversa aponta para cá. Tudo que o kit cria nasce desligado. Com follow-up
 * já montado, o do kit vem desmarcado e, marcado, avisa que substitui (CFG-1).
 * É o miolo da seção: o cartão e o título são da página.
 */
export default function KitInicialSettings() {
  const { data: org } = useOrganization();
  const gerar = useGenerateStarterKit();
  const aplicar = useApplyStarterKit();
  const followupConfig = useFollowupConfig();
  const followupPassos = useFollowupSteps();
  const [kit, setKit] = useState<KitInicial | null>(null);
  const [selecao, setSelecao] = useState<SelecaoKit | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const jaAplicado = (org as { starter_kit_applied_at?: string | null } | null | undefined)?.starter_kit_applied_at ?? null;

  const situacao = situacaoDoFollowup(followupConfig, followupPassos);
  // Montar leva cerca de um minuto: a seleção usa o que se sabe do follow-up quando o kit chega.
  const situacaoRef = useRef(situacao);
  situacaoRef.current = situacao;

  const gerarKit = async () => {
    setErro(null);
    try {
      const k = await gerar.mutateAsync();
      setKit(k);
      setSelecao(selecionarTudo(k, { followupMontado: situacaoRef.current !== "nao" }));
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível montar o kit.");
    }
  };

  const alternar = (bloco: Exclude<BlocoKit, "followup">, i: number) => {
    if (!selecao) return;
    const atual = selecao[bloco];
    setSelecao({ ...selecao, [bloco]: atual.includes(i) ? atual.filter((x) => x !== i) : [...atual, i] });
  };

  const totalSelecionado = selecao
    ? selecao.automations.length + (selecao.followup ? 1 : 0) + selecao.sequences.length + selecao.email_templates.length + selecao.whatsapp_templates.length + selecao.quick_replies.length
    : 0;

  // De volta ao começo. O erro de um "Montar de novo" que falhou sai junto: ele era
  // do kit que saiu da tela.
  const descartar = () => {
    setKit(null);
    setSelecao(null);
    setErro(null);
  };

  // O aviso fica: nada nesta tela mostra o que foi criado (ele mora em outras telas).
  const aplicarKit = async () => {
    if (!kit || !selecao) return;
    try {
      const feitos = await aplicar.mutateAsync({ kit, selecao });
      const total = Object.values(feitos).reduce((a, b) => a + b, 0);
      toast.success(`${total} ${total === 1 ? "item aplicado" : "itens aplicados"}. Automações e follow-up nascem desligados: ligue em Configurações › Automações quando quiser.`);
      descartar();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível aplicar o kit.");
    }
  };

  if (!kit) {
    return (
      <div className={s.pilha} data-testid="kit-inicial">
        <p className={s.texto}>
          A IA monta automações, follow-up de WhatsApp, sequências de e-mail, modelos e respostas rápidas com a cara da sua
          empresa, a partir do que está em Configurações › Empresa. Você escolhe o que entra; tudo nasce desligado.
          {jaAplicado && " Um kit já foi aplicado nesta organização: aplicar de novo cria itens adicionais."}
        </p>
        {erro && <ErroAoMontar texto={erro} />}
        <div className={s.botoes}>
          <Botao
            icone={<Sparkles size={18} strokeWidth={1.5} />}
            onClick={() => void gerarKit()}
            carregando={gerar.isPending}
            data-testid="kit-inicial-montar"
          >
            {gerar.isPending ? "Montando… leva cerca de um minuto" : "Montar kit com IA"}
          </Botao>
        </div>
      </div>
    );
  }

  const followupMarcado = !!selecao?.followup;

  return (
    <div className={s.pilha} data-testid="kit-inicial">
      {(Object.keys(ROTULOS) as BlocoKit[]).map((bloco) => {
        if (bloco === "followup") {
          if (!kit.followup) return null;
          return (
            <fieldset key={bloco} className={s.grupo} data-testid="kit-bloco-followup">
              <legend className={classesCampo.rotulo}>{ROTULOS.followup}</legend>
              <label className={s.item}>
                <Checkbox
                  checked={followupMarcado}
                  onCheckedChange={(v) => selecao && setSelecao({ ...selecao, followup: v === true })}
                  aria-label={ROTULOS.followup}
                  data-testid="kit-item-followup"
                />
                <span className={s.itemTextos}>
                  <span className={s.itemNome}>
                    {kit.followup.steps.length === 1 ? "1 passo" : `${kit.followup.steps.length} passos`}, até{" "}
                    {kit.followup.max_attempts} {kit.followup.max_attempts === 1 ? "tentativa" : "tentativas"}
                  </span>
                  {situacao === "sim" && !followupMarcado ? (
                    <span className={s.itemDetalhe} data-testid="kit-followup-desmarcado">
                      Veio desmarcado porque você já tem um follow-up montado.
                    </span>
                  ) : null}
                </span>
              </label>
              <ul className={s.passos}>
                {kit.followup.steps.map((p, i) => <li key={i}>Após {p.delay_hours}h: {p.message}</li>)}
              </ul>
              {followupMarcado && situacao !== "nao" ? <AvisoDoFollowup situacao={situacao} /> : null}
            </fieldset>
          );
        }
        const itens = kit[bloco] as { name?: string; shortcut?: string; subject?: string; body_text?: string; description?: string; content?: string }[];
        if (!itens.length) return null;
        return (
          <fieldset key={bloco} className={s.grupo}>
            <legend className={classesCampo.rotulo}>{ROTULOS[bloco]}</legend>
            <ul className={s.itens}>
              {itens.map((item, i) => (
                <li key={i}>
                  <label className={s.item}>
                    <Checkbox
                      checked={!!selecao?.[bloco].includes(i)}
                      onCheckedChange={() => alternar(bloco, i)}
                      aria-label={item.name ?? item.shortcut ?? `item ${i + 1}`}
                      data-testid={`kit-item-${bloco}-${i}`}
                    />
                    <span className={s.itemTextos}>
                      <span>
                        <span className={s.itemNome}>{item.name ?? (item.shortcut ? `/${item.shortcut}` : "")}</span>
                        {item.subject ? ` · ${item.subject}` : ""}{item.description ? ` · ${item.description}` : ""}
                      </span>
                      {item.body_text ? <span className={s.itemDetalhe}>{item.body_text}</span> : null}
                      {item.content ? <span className={s.itemDetalhe}>{item.content}</span> : null}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </fieldset>
        );
      })}
      {/* "Montar de novo" que falha: o kit de antes fica, e o erro aparece junto dos botões. */}
      {erro && <ErroAoMontar texto={erro} />}
      <div className={s.botoes}>
        <Botao
          onClick={() => void aplicarKit()}
          disabled={totalSelecionado === 0}
          carregando={aplicar.isPending}
          data-testid="kit-inicial-aplicar"
        >
          {aplicar.isPending ? "Aplicando…" : `Aplicar ${totalSelecionado === 1 ? "1 item" : `${totalSelecionado} itens`}`}
        </Botao>
        <Botao
          variante="contorno"
          icone={<RefreshCw size={18} strokeWidth={1.5} />}
          onClick={() => void gerarKit()}
          carregando={gerar.isPending}
          disabled={aplicar.isPending}
        >
          Montar de novo
        </Botao>
        <Botao variante="discreto" onClick={descartar} disabled={aplicar.isPending}>
          Descartar
        </Botao>
      </div>
    </div>
  );
}
