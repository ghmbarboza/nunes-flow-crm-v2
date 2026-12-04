import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Plus } from "lucide-react";
import { AreaTexto, Botao, Campo, CampoDeEscolha, CartaoTopo } from "@/components/via";
import { classesCampo } from "@/components/via/Campo";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAutomations } from "@/hooks/useAutomations";
import {
  DEFAULT_CAPTURE_FIELDS, parseFields, slugify, useCaptureFormTargets, useSaveCaptureForm,
  type CaptureField, type CaptureForm,
} from "@/hooks/useCaptureForms";
import type { Salvo } from "@/hooks/useResultadoNaLista";
import { Interruptor } from "../agenda/pecas";
import { s } from "../funil/estilos";
import { CampoDoFormulario } from "./CampoDoFormulario";
import { COM_OPCOES } from "./textos";

const NONE = "__none__";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  form: CaptureForm | null;
  /** Depois de gravar: a lista destaca a linha (o `id` é o endereço, único na empresa). */
  aoSalvar?: (salvo: Salvo) => void;
};

/**
 * Cria ou edita um formulário de captura: os campos, para onde o contato vai no funil e
 * o que acontece depois do envio. Grava o mesmo de sempre (as mesmas validações e os
 * mesmos valores); sem aviso de sucesso, porque a linha aparece na lista e brilha.
 */
export function ConstrutorDeFormulario({ open, onOpenChange, form, aoSalvar }: Props) {
  const isEdit = !!form;
  const saveForm = useSaveCaptureForm();
  const { data: targets } = useCaptureFormTargets();
  const { data: automations } = useAutomations();

  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [fields, setFields] = useState<CaptureField[]>(DEFAULT_CAPTURE_FIELDS);
  const [isActive, setIsActive] = useState(true);
  const [pipelineId, setPipelineId] = useState<string>(NONE);
  const [stageId, setStageId] = useState<string>(NONE);
  const [automationId, setAutomationId] = useState<string>(NONE);
  const [sourceDefault, setSourceDefault] = useState("capture_form");
  const [successMessage, setSuccessMessage] = useState("");
  const [redirectUrl, setRedirectUrl] = useState("");
  const [consentText, setConsentText] = useState("");
  const [corPrimaria, setCorPrimaria] = useState("");

  useEffect(() => {
    if (!open) return;
    setSourceDefault(form?.source_default ?? "capture_form");
    setSuccessMessage(form?.success_message ?? "");
    setRedirectUrl(form?.redirect_url ?? "");
    setConsentText(form?.consent_text ?? "");
    setCorPrimaria(((form?.theme as { primary?: string } | null)?.primary) ?? "");
    setName(form?.name ?? "");
    setSlug(form?.slug ?? "");
    setSlugTouched(!!form);
    const parsed = form ? parseFields(form.fields) : [];
    setFields(parsed.length > 0 ? parsed : DEFAULT_CAPTURE_FIELDS.map((f) => ({ ...f })));
    setIsActive(form?.is_active ?? true);
    setPipelineId(form?.target_pipeline_id ?? NONE);
    setStageId(form?.target_stage_id ?? NONE);
    setAutomationId(form?.automation_id ?? NONE);
  }, [open, form]);

  // O endereço segue o nome enquanto a pessoa não mexer nele.
  useEffect(() => {
    if (!slugTouched) setSlug(slugify(name));
  }, [name, slugTouched]);

  const stagesForPipeline = useMemo(() => {
    if (!targets || pipelineId === NONE) return [];
    return targets.stages.filter((st) => st.pipeline_id === pipelineId);
  }, [targets, pipelineId]);

  const setField = (index: number, patch: Partial<CaptureField>) =>
    setFields((prev) => prev.map((f, i) => (i === index ? { ...f, ...patch } : f)));

  const addField = () =>
    setFields((prev) => [
      ...prev,
      { key: `campo_${prev.length + 1}`, label: "Novo campo", type: "text", required: false },
    ]);

  const removeField = (index: number) =>
    setFields((prev) => prev.filter((_, i) => i !== index));

  const moveField = (index: number, dir: -1 | 1) =>
    setFields((prev) => {
      const next = [...prev];
      const target = index + dir;
      if (target < 0 || target >= next.length) return prev;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });

  const submit = async () => {
    if (!name.trim()) {
      toast.error("Informe o nome do formulário.");
      return;
    }
    if (fields.length === 0) {
      toast.error("Adicione ao menos um campo.");
      return;
    }
    if (fields.some((f) => !f.key.trim() || !f.label.trim())) {
      toast.error("Todo campo precisa de chave e rótulo.");
      return;
    }
    const keys = fields.map((f) => f.key.trim());
    if (new Set(keys).size !== keys.length) {
      toast.error("Há campos com chaves duplicadas.");
      return;
    }
    const hasEmail = fields.some((f) => f.type === "email" || f.key === "email");
    const hasPhone = fields.some((f) => f.type === "phone" || f.key === "phone");
    const hasName = fields.some((f) => f.key === "name" || f.type === "text");
    if (!hasName || !(hasEmail || hasPhone)) {
      toast.error("O formulário precisa de um campo de nome e de um de e-mail ou telefone.");
      return;
    }
    if (fields.some((f) => COM_OPCOES.includes(f.type) && !(f.options ?? []).length)) {
      toast.error("Campos de lista e escolha única precisam de opções.");
      return;
    }

    const desde = Date.now();
    try {
      await saveForm.mutateAsync({
        id: form?.id,
        name: name.trim(),
        slug: slug.trim(),
        fields: fields.map((f) => ({ ...f, key: f.key.trim(), label: f.label.trim() })),
        is_active: isActive,
        target_pipeline_id: pipelineId === NONE ? null : pipelineId,
        target_stage_id: stageId === NONE ? null : stageId,
        automation_id: automationId === NONE ? null : automationId,
        source_default: sourceDefault,
        success_message: successMessage,
        redirect_url: redirectUrl,
        consent_text: consentText,
        theme: corPrimaria.trim() ? { primary: corPrimaria.trim() } : {},
      });
      onOpenChange(false);
      // O endereço gravado é o que o salvar normaliza (o mesmo slugify).
      aoSalvar?.({ id: slugify(slug.trim() || name.trim()), criado: !isEdit, desde });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível salvar o formulário.");
    }
  };

  const origem = typeof window !== "undefined" ? window.location.origin : "";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] max-w-2xl overflow-y-auto" data-testid="form-builder">
        <DialogHeader>
          <DialogTitle>{isEdit ? "Editar formulário" : "Novo formulário"}</DialogTitle>
          <DialogDescription>
            Os campos que a pessoa preenche e para onde o contato vai no seu funil.
          </DialogDescription>
        </DialogHeader>

        <div className={s.janela}>
          <div className={`${s.bloco} ${s.grade}`} data-colunas="2">
            <Campo id="cf-name" rotulo="Nome" autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
            <Campo
              id="cf-slug"
              rotulo="Endereço da página"
              prefixo="/f/"
              placeholder="meu-formulario"
              autoComplete="off"
              spellCheck={false}
              value={slug}
              onChange={(e) => {
                setSlugTouched(true);
                setSlug(e.target.value);
              }}
              onBlur={() => setSlug(slugify(slug))}
              dica={<span className={s.mono}>{origem}/f/{slugify(slug) || "…"}</span>}
            />
          </div>

          <section className={s.bloco} aria-labelledby="cf-campos-titulo">
            <CartaoTopo
              id="cf-campos-titulo"
              nivel={3}
              titulo="Campos"
              apoio="Nome e e-mail (ou telefone) viram o contato; os outros campos ficam na ficha como campos extras."
              acao={
                <Botao variante="contorno" tamanho="compacto" icone={<Plus size={18} strokeWidth={1.5} />} onClick={addField} data-testid="cf-adicionar-campo">
                  Adicionar campo
                </Botao>
              }
            />
            <ul className={s.campos}>
              {fields.map((field, i) => (
                <CampoDoFormulario
                  key={i}
                  campo={field}
                  indice={i}
                  campos={fields}
                  aoMudar={(patch) => setField(i, patch)}
                  aoMover={(dir) => moveField(i, dir)}
                  aoRemover={() => removeField(i)}
                />
              ))}
            </ul>
          </section>

          <section className={s.bloco} aria-labelledby="cf-destino-titulo">
            <CartaoTopo id="cf-destino-titulo" nivel={3} titulo="Para onde vai o contato" />
            <div className={s.grade} data-colunas="2">
              <CampoDeEscolha id="cf-funil" rotulo="Funil">
                <Select
                  value={pipelineId}
                  onValueChange={(v) => {
                    setPipelineId(v);
                    setStageId(NONE);
                  }}
                >
                  <SelectTrigger id="cf-funil" className={classesCampo.gatilho}>
                    <SelectValue placeholder="Funil padrão" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>Funil padrão da empresa</SelectItem>
                    {(targets?.pipelines ?? []).map((p) => (
                      <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </CampoDeEscolha>
              <CampoDeEscolha id="cf-etapa" rotulo="Etapa">
                <Select value={stageId} onValueChange={setStageId} disabled={pipelineId === NONE}>
                  <SelectTrigger id="cf-etapa" className={classesCampo.gatilho}>
                    <SelectValue placeholder="Primeira etapa" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>Primeira etapa do funil</SelectItem>
                    {stagesForPipeline.map((st) => (
                      <SelectItem key={st.id} value={st.id}>{st.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </CampoDeEscolha>
              <CampoDeEscolha id="cf-automacao" rotulo="Automação ao receber (opcional)" className={s.inteira}>
                <Select value={automationId} onValueChange={setAutomationId}>
                  <SelectTrigger id="cf-automacao" className={classesCampo.gatilho}>
                    <SelectValue placeholder="Nenhuma" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>Nenhuma</SelectItem>
                    {(automations ?? []).map((a) => (
                      <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </CampoDeEscolha>
            </div>
          </section>

          <section className={s.bloco} aria-labelledby="cf-depois-titulo">
            <CartaoTopo id="cf-depois-titulo" nivel={3} titulo="Origem, aparência e depois do envio" />
            <div className={s.grade} data-colunas="2">
              <Campo
                id="cf-source"
                rotulo="Origem padrão do contato"
                dica="Se o endereço tiver utm_source, ele vence."
                autoComplete="off"
                value={sourceDefault}
                onChange={(e) => setSourceDefault(e.target.value)}
                placeholder="capture_form"
              />
              <Campo
                id="cf-color"
                rotulo="Cor principal (opcional)"
                autoComplete="off"
                value={corPrimaria}
                onChange={(e) => setCorPrimaria(e.target.value)}
                placeholder="#1F5EFF"
              />
              <AreaTexto
                id="cf-success"
                rotulo="Mensagem depois do envio"
                linhas={2}
                className={s.inteira}
                value={successMessage}
                onChange={(e) => setSuccessMessage(e.target.value)}
                placeholder="Obrigado pelo interesse. Em breve entraremos em contato."
              />
              <Campo
                id="cf-redirect"
                rotulo="Levar para outra página (opcional)"
                type="url"
                inputMode="url"
                autoComplete="off"
                value={redirectUrl}
                onChange={(e) => setRedirectUrl(e.target.value)}
                placeholder="https://seusite.com.br/obrigado"
              />
              <Campo
                id="cf-consent"
                rotulo="Texto de consentimento (opcional)"
                autoComplete="off"
                value={consentText}
                onChange={(e) => setConsentText(e.target.value)}
                placeholder="Ao enviar, você concorda em receber contato."
              />
            </div>
            <Interruptor
              id="cf-ativo"
              rotulo="Formulário ativo"
              dica="Desligado, a página e o código no site deixam de aceitar envios."
              ligado={isActive}
              aoMudar={setIsActive}
            />
          </section>
        </div>

        <DialogFooter className="gap-2">
          <Botao variante="contorno" onClick={() => onOpenChange(false)}>
            Cancelar
          </Botao>
          <Botao onClick={submit} carregando={saveForm.isPending} data-testid="form-salvar">
            {isEdit ? "Salvar" : "Criar formulário"}
          </Botao>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
