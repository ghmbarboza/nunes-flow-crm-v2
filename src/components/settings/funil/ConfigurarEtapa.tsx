import { useState } from "react";
import { toast } from "sonner";
import { AreaTexto, Botao, Campo, CampoDeEscolha } from "@/components/via";
import { classesCampo } from "@/components/via/Campo";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useUpdateStageConfig, type PipelineStage } from "@/hooks/useDeals";
import type { Salvo } from "@/hooks/useResultadoNaLista";
import { REQUIRED_FIELD_OPTIONS, parseRequiredFields, type RequiredFieldRule } from "@/lib/required-fields";
import { Variavel } from "../agenda/pecas";
import { s } from "./estilos";

const QUALQUER_ANTERIOR = "__any__";

type Props = {
  etapa: PipelineStage;
  /** As etapas do funil: a origem do gatilho por resposta é uma delas. */
  etapas: PipelineStage[];
  onClose: () => void;
  /** Depois de gravar: a lista destaca a linha (o `id` é o nome da etapa). */
  aoSalvar?: (salvo: Salvo) => void;
};

/**
 * O que acontece QUANDO um negócio entra na etapa: a mensagem automática (Parte 3 do
 * Sprint 10A), os campos obrigatórios para entrar (Parte 5) e o gatilho por resposta
 * (Parte 9). Montada só enquanto aberta: cada abertura parte dos dados da etapa.
 *
 * O agendamento em si é o trigger schedule_stage_message no banco: esta janela só grava
 * o modelo e o atraso na etapa. A validação dos campos obrigatórios roda no cliente ao
 * mover o negócio (em Negócios e na ficha). Sem aviso de sucesso: a linha da etapa mostra
 * o resumo novo e brilha.
 */
export function ConfigurarEtapa({ etapa, etapas, onClose, aoSalvar }: Props) {
  const salvar = useUpdateStageConfig();
  const [template, setTemplate] = useState(etapa.auto_message_template ?? "");
  const [delay, setDelay] = useState(String(etapa.auto_message_delay_hours ?? 0));
  const [obrigatorios, setObrigatorios] = useState<Set<string>>(
    () => new Set(parseRequiredFields(etapa.required_fields).map((r) => r.field)),
  );
  const [moveOnReply, setMoveOnReply] = useState(etapa.move_on_reply);
  const [moveFrom, setMoveFrom] = useState<string>(etapa.move_on_reply_from_stage_id ?? QUALQUER_ANTERIOR);

  const alternarCampo = (field: string, marcado: boolean) => {
    setObrigatorios((prev) => {
      const next = new Set(prev);
      if (marcado) next.add(field);
      else next.delete(field);
      return next;
    });
  };

  const submeter = async (removendo = false) => {
    const required_fields: RequiredFieldRule[] = REQUIRED_FIELD_OPTIONS
      .filter((o) => obrigatorios.has(o.field))
      .map((o) => (o.min !== undefined ? { field: o.field, min: o.min } : { field: o.field }));
    const desde = Date.now();
    try {
      await salvar.mutateAsync({
        id: etapa.id,
        auto_message_template: removendo ? null : template.trim() || null,
        auto_message_delay_hours: removendo ? 0 : Math.max(0, Number(delay) || 0),
        required_fields,
        move_on_reply: moveOnReply,
        move_on_reply_from_stage_id: moveOnReply && moveFrom !== QUALQUER_ANTERIOR ? moveFrom : null,
      });
      onClose();
      aoSalvar?.({ id: etapa.name, criado: false, desde });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível salvar.");
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto" data-testid="stage-config-dialog">
        <DialogHeader>
          <DialogTitle>Configurar etapa · {etapa.name}</DialogTitle>
          <DialogDescription>
            A mensagem que sai quando um negócio com contato entra nesta etapa, e o que ele precisa ter
            para poder entrar.
          </DialogDescription>
        </DialogHeader>
        <div className={s.janela}>
          <div className={s.bloco}>
            <AreaTexto
              id="stage-template"
              rotulo="Mensagem automática"
              linhas={4}
              placeholder="Olá {{contact.first_name}}! Vi que avançamos para a próxima etapa…"
              dica={
                <>
                  Sai para o contato do negócio depois do atraso abaixo. Mover o negócio para outra etapa cancela o
                  que ainda não saiu. <Variavel nome="contact.first_name" />, <Variavel nome="contact.last_name" /> e{" "}
                  <Variavel nome="contact.name" /> viram o nome do contato.
                </>
              }
              value={template}
              onChange={(e) => setTemplate(e.target.value)}
              data-testid="stage-template"
            />
            <Campo
              id="stage-delay"
              rotulo="Enviar depois de (horas)"
              type="number"
              inputMode="numeric"
              min="0"
              largura="curta"
              dica="Com 0, sai na primeira verificação do envio (até 5 minutos)."
              value={delay}
              onChange={(e) => setDelay(e.target.value)}
              data-testid="stage-delay"
            />
          </div>

          <fieldset className={`${s.bloco} ${s.grupo}`}>
            <legend className={s.legenda}>Campos obrigatórios para entrar nesta etapa</legend>
            <p className={s.dica}>
              Ao mover um negócio para cá (em Negócios ou pela ficha), o sistema bloqueia a mudança e lista o que
              falta preencher.
            </p>
            <div>
              {REQUIRED_FIELD_OPTIONS.map((opt) => (
                <label key={opt.field} className={s.marcar}>
                  <Checkbox
                    checked={obrigatorios.has(opt.field)}
                    onCheckedChange={(v) => alternarCampo(opt.field, v === true)}
                    data-testid={`stage-required-${opt.field}`}
                  />
                  {opt.label}
                </label>
              ))}
            </div>
          </fieldset>

          {/* Gatilho por resposta no WhatsApp (Parte 9 do Sprint 10A). */}
          <div className={s.bloco}>
            <label className={s.marcar} data-alto="">
              <Checkbox
                checked={moveOnReply}
                onCheckedChange={(v) => setMoveOnReply(v === true)}
                aria-describedby="stage-move-on-reply-dica"
                data-testid="stage-move-on-reply"
              />
              <span className="grid gap-0.5">
                <span>Quando o contato responder pelo WhatsApp, mover o negócio para esta etapa</span>
                <span id="stage-move-on-reply-dica" className={s.dica}>
                  Fecha o ciclo do follow-up: o contato responde e o negócio avança sozinho.
                </span>
              </span>
            </label>
            {moveOnReply && (
              <div className={s.recuo}>
                <CampoDeEscolha id="stage-move-from" rotulo="Só se o negócio estiver em">
                  <Select value={moveFrom} onValueChange={setMoveFrom}>
                    <SelectTrigger id="stage-move-from" className={classesCampo.gatilho} data-testid="stage-move-from">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={QUALQUER_ANTERIOR}>Qualquer etapa anterior</SelectItem>
                      {etapas
                        .filter((e) => e.id !== etapa.id)
                        .map((e) => (
                          <SelectItem key={e.id} value={e.id}>
                            <span className="inline-flex items-center gap-2">
                              <span className="h-2 w-2 rounded-full" style={{ background: e.color }} aria-hidden />
                              {e.name}
                            </span>
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                </CampoDeEscolha>
              </div>
            )}
          </div>
        </div>
        <DialogFooter className={etapa.auto_message_template ? "gap-2 sm:justify-between" : "gap-2"}>
          {etapa.auto_message_template ? (
            <Botao variante="discreto" onClick={() => submeter(true)} disabled={salvar.isPending} data-testid="stage-remover-mensagem">
              Remover a mensagem
            </Botao>
          ) : null}
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            <Botao variante="contorno" onClick={onClose}>Cancelar</Botao>
            <Botao onClick={() => submeter(false)} carregando={salvar.isPending} data-testid="stage-salvar">
              Salvar
            </Botao>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
