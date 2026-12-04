import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { AreaTexto, Botao, Campo } from "@/components/via";
import { useSendEmail } from "@/hooks/useEmails";
import { useEmailTemplates } from "@/hooks/useEmailTemplates";

const SEM_MODELO = "__none__";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Pré-preenche destinatário/conversa ao responder. */
  preset?: { to?: string; subject?: string; contactId?: string | null; threadId?: string | null };
  /**
   * Quem abriu mostra o resultado: recebe a conversa do e-mail enviado (ou null, quando o
   * envio não devolve uma). Com ele, a janela não dá aviso de sucesso; sem ele, avisa.
   */
  aoEnviar?: (conversa: string | null) => void;
}

export function ComposeEmailDialog({ open, onOpenChange, preset, aoEnviar }: Props) {
  const sendEmail = useSendEmail();
  const { data: templates } = useEmailTemplates();

  const [form, setForm] = useState({ to: "", subject: "", body: "" });
  const [modelo, setModelo] = useState(SEM_MODELO);

  useEffect(() => {
    if (open) {
      setForm({ to: preset?.to ?? "", subject: preset?.subject ?? "", body: "" });
      setModelo(SEM_MODELO);
    }
  }, [open, preset]);

  const aplicarModelo = (id: string) => {
    setModelo(id);
    if (id === SEM_MODELO) return;
    const template = templates?.find((t) => t.id === id);
    if (!template) return;
    setForm((f) => ({ ...f, subject: template.subject, body: template.body_html }));
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!form.to.trim() || !form.subject.trim()) {
      toast.error("Informe o destinatário e o assunto.");
      return;
    }
    try {
      const enviado = (await sendEmail.mutateAsync({
        to: form.to.trim(),
        subject: form.subject.trim(),
        body_html: form.body,
        contact_id: preset?.contactId ?? null,
        thread_id: preset?.threadId ?? null,
      })) as { thread_id?: string | null } | null | undefined;
      onOpenChange(false);
      if (aoEnviar) aoEnviar(enviado?.thread_id ?? preset?.threadId ?? null);
      else toast.success("E-mail enviado.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível enviar o e-mail.");
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* No celular a janela rola por dentro: o Enviar fica alcançável. */}
      <DialogContent className="max-h-[90dvh] max-w-2xl overflow-y-auto" data-testid="compose-dialog">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Novo e-mail</DialogTitle>
            <DialogDescription>Enviado pela sua conta do Gmail conectada.</DialogDescription>
          </DialogHeader>

          <div className="grid gap-4 sm:grid-cols-2">
            <Campo
              id="to"
              rotulo="Para"
              type="email"
              autoComplete="email"
              value={form.to}
              onChange={(e) => setForm({ ...form, to: e.target.value })}
              placeholder="cliente@empresa.com"
            />
            <div className="grid content-start gap-2">
              <Label htmlFor="template">Modelo</Label>
              <Select value={modelo} onValueChange={aplicarModelo}>
                {/* A mesma altura do campo ao lado: 48 no celular, 40 no computador. */}
                <SelectTrigger
                  id="template"
                  aria-label="Modelo"
                  className="h-12 rounded-[var(--via-r-controle)] border-[color:var(--via-borda-campo)] text-[color:var(--via-tinta)] min-[900px]:h-10"
                >
                  <SelectValue placeholder="Sem modelo" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={SEM_MODELO}>Sem modelo</SelectItem>
                  {(templates ?? []).map((t) => (
                    <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <Campo
            id="subject"
            rotulo="Assunto"
            value={form.subject}
            onChange={(e) => setForm({ ...form, subject: e.target.value })}
          />
          <AreaTexto
            id="body"
            rotulo="Mensagem"
            linhas={8}
            value={form.body}
            onChange={(e) => setForm({ ...form, body: e.target.value })}
            placeholder="Escreva sua mensagem"
          />

          <DialogFooter className="gap-2 sm:space-x-0">
            <Botao type="button" variante="contorno" onClick={() => onOpenChange(false)}>
              Cancelar
            </Botao>
            <Botao type="submit" carregando={sendEmail.isPending} data-testid="compose-enviar">
              Enviar
            </Botao>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
