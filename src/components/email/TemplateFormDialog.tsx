import { useEffect, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AreaTexto, Botao, Campo, type Classes } from "@/components/via";
import { EmailHtmlFrame } from "@/components/email/EmailHtmlFrame";
import { useSaveEmailTemplate, type EmailTemplate } from "@/hooks/useEmailTemplates";
import type { Salvo } from "@/hooks/useResultadoNaLista";
import { TEMPLATE_VARIABLES, renderTemplate, sampleContext } from "@/lib/templates";
import estilos from "./TemplateFormDialog.module.css";

const s = estilos as Classes<"variaveis" | "variavel" | "conteudo" | "previa" | "assuntoDaPrevia">;

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  template?: EmailTemplate | null;
  /**
   * Quem abriu mostra o resultado (a lista destaca a linha). Com ele, a janela não dá aviso de
   * sucesso; sem ele, avisa como sempre.
   */
  aoSalvar?: (salvo: Salvo) => void;
}

export function TemplateFormDialog({ open, onOpenChange, template, aoSalvar }: Props) {
  const isEdit = !!template;
  const saveTemplate = useSaveEmailTemplate();
  const bodyRef = useRef<HTMLTextAreaElement>(null);

  const [form, setForm] = useState({ name: "", subject: "", body_html: "" });

  useEffect(() => {
    if (!open) return;
    setForm({
      name: template?.name ?? "",
      subject: template?.subject ?? "",
      body_html: template?.body_html ?? "",
    });
  }, [open, template]);

  // Insere a variável na posição do cursor do conteúdo.
  const insertVariable = (token: string) => {
    const el = bodyRef.current;
    if (!el) {
      setForm((f) => ({ ...f, body_html: f.body_html + token }));
      return;
    }
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const next = form.body_html.slice(0, start) + token + form.body_html.slice(end);
    setForm((f) => ({ ...f, body_html: next }));
    // Reposiciona o cursor depois da variável.
    requestAnimationFrame(() => {
      el.focus();
      el.selectionStart = el.selectionEnd = start + token.length;
    });
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const nome = form.name.trim();
    if (!nome || !form.subject.trim()) {
      toast.error("Informe o nome e o assunto do modelo.");
      return;
    }
    // Antes de gravar: a lista espera recarregar depois disto para destacar a linha.
    const desde = Date.now();
    try {
      const { id } = await saveTemplate.mutateAsync({
        id: template?.id,
        name: nome,
        subject: form.subject.trim(),
        body_html: form.body_html,
      });
      if (aoSalvar) aoSalvar({ id, criado: !isEdit, desde });
      else toast.success(isEdit ? "Modelo salvo." : "Modelo criado.");
      onOpenChange(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível salvar o modelo.");
    }
  };

  const ctx = sampleContext();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* No celular a janela rola por dentro: o salvar fica alcançável. */}
      <DialogContent className="max-h-[90dvh] max-w-3xl overflow-y-auto" data-testid="template-dialog">
        <form onSubmit={submit} className="grid min-w-0 gap-4">
          <DialogHeader>
            <DialogTitle>{isEdit ? "Editar modelo" : "Novo modelo"}</DialogTitle>
            <DialogDescription>
              As variáveis trocam pelos dados do contato na hora de enviar.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-4 sm:grid-cols-2">
            <Campo
              id="tpl-name"
              rotulo="Nome"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              autoFocus
            />
            <Campo
              id="tpl-subject"
              rotulo="Assunto"
              value={form.subject}
              onChange={(e) => setForm({ ...form, subject: e.target.value })}
            />
          </div>

          <Tabs defaultValue="edit" className="min-w-0">
            <TabsList>
              <TabsTrigger value="edit">Editar</TabsTrigger>
              <TabsTrigger value="preview">Prévia</TabsTrigger>
            </TabsList>
            <TabsContent value="edit" className="grid gap-3 pt-2">
              <div className={s.variaveis} role="group" aria-label="Variáveis para inserir no conteúdo">
                {/* O botão diz o dado em português; o código que entra no conteúdo fica na dica. */}
                {TEMPLATE_VARIABLES.map((v) => (
                  <button
                    key={v.token}
                    type="button"
                    onClick={() => insertVariable(v.token)}
                    className={s.variavel}
                    title={v.token}
                    aria-label={`Inserir ${v.label.toLowerCase()}`}
                  >
                    {v.label}
                  </button>
                ))}
              </div>
              <AreaTexto
                ref={bodyRef}
                id="tpl-body"
                rotulo="Conteúdo"
                linhas={12}
                value={form.body_html}
                onChange={(e) => setForm({ ...form, body_html: e.target.value })}
                placeholder="<p>Olá {{contact.first_name}},</p>"
                className={s.conteudo}
              />
            </TabsContent>
            <TabsContent value="preview" className="pt-2">
              <div className={s.previa}>
                <p className={s.assuntoDaPrevia}>{renderTemplate(form.subject, ctx) || "Sem assunto"}</p>
                {/* Quadro isolado: um modelo com script (de membro, IA ou biblioteca) não roda na sessão de quem abre. */}
                <EmailHtmlFrame html={renderTemplate(form.body_html, ctx)} titulo="Prévia do modelo" />
              </div>
            </TabsContent>
          </Tabs>

          <DialogFooter className="gap-2 sm:space-x-0">
            <Botao type="button" variante="contorno" onClick={() => onOpenChange(false)}>
              Cancelar
            </Botao>
            <Botao type="submit" carregando={saveTemplate.isPending} data-testid="template-salvar">
              {isEdit ? "Salvar" : "Criar modelo"}
            </Botao>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
