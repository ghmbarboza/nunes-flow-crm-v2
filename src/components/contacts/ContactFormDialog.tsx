import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { AlertTriangle } from "lucide-react";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { useCompanies } from "@/hooks/useCompanies";
import {
  CONTACT_STATUS_LABEL, useCheckDuplicateContact, useCreateContact, useUpdateContact,
  type Contact, type ContactStatus, type DuplicadoDoContato,
} from "@/hooks/useContacts";
import type { Salvo } from "@/hooks/useResultadoNaLista";

const STATUSES = Object.keys(CONTACT_STATUS_LABEL) as ContactStatus[];
const NO_COMPANY = "__none__";

/** E-mail como a checagem compara: sem diferença de caixa e de espaço. */
const chaveDoEmail = (email: string | null | undefined) => (email ?? "").trim().toLowerCase();
const semEspaco = (valor: string | null | undefined) => (valor ?? "").trim();

function nomeDoContato(c: Contact): string {
  return [c.first_name, c.last_name].filter(Boolean).join(" ") || c.email || "Sem nome";
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Quando presente, o diálogo edita em vez de criar. */
  contact?: Contact | null;
  /**
   * Quem abriu mostra o resultado (a lista destaca a linha; se o filtro esconde, avisa).
   * Com ele a janela não dá aviso de sucesso; sem ele, avisa como sempre.
   */
  aoSalvar?: (salvo: Salvo) => void;
}

export function ContactFormDialog({ open, onOpenChange, contact, aoSalvar }: Props) {
  const isEdit = !!contact;
  const { data: companies } = useCompanies();
  const createContact = useCreateContact();
  const updateContact = useUpdateContact();
  const checkDuplicate = useCheckDuplicateContact();

  // Outro contato com o mesmo e-mail: bloqueia, sem "Criar mesmo assim".
  const [porEmail, setPorEmail] = useState<Contact | null>(null);
  // Outro contato com o mesmo telefone: só avisa. O botão vira "Criar mesmo assim" e a segunda
  // tentativa grava, porque telefone de empresa é dividido.
  const [duplicate, setDuplicate] = useState<Contact | null>(null);
  const botaoSalvar = useRef<HTMLButtonElement>(null);

  // O aviso entra logo acima dos botões e os empurra para fora da parte visível da janela: rola
  // até o rodapé (o pai do botão de salvar), para a pessoa ver o aviso e os botões.
  useEffect(() => {
    if (porEmail || duplicate) botaoSalvar.current?.parentElement?.scrollIntoView?.({ block: "nearest" });
  }, [porEmail, duplicate]);

  const [form, setForm] = useState({
    first_name: "",
    last_name: "",
    email: "",
    phone: "",
    whatsapp_phone: "",
    title: "",
    status: "lead" as ContactStatus,
    company_id: NO_COMPANY,
    source: "",
  });

  // Recarrega o formulário sempre que o diálogo abre, para não vazar o estado da edição anterior.
  useEffect(() => {
    if (!open) return;
    setPorEmail(null);
    setDuplicate(null);
    setForm({
      first_name: contact?.first_name ?? "",
      last_name: contact?.last_name ?? "",
      email: contact?.email ?? "",
      phone: contact?.phone ?? "",
      whatsapp_phone: contact?.whatsapp_phone ?? "",
      title: contact?.title ?? "",
      status: contact?.status ?? "lead",
      company_id: contact?.company_id ?? NO_COMPANY,
      source: contact?.source ?? "",
    });
  }, [open, contact]);

  const isSaving = createContact.isPending || updateContact.isPending || checkDuplicate.isPending;

  /** Mudou e-mail, telefone ou WhatsApp depois do aviso? A checagem vale de novo. */
  const setIdentityField = (field: "email" | "phone" | "whatsapp_phone", value: string) => {
    if (field === "email") setPorEmail(null);
    setDuplicate(null);
    setForm((f) => ({ ...f, [field]: value }));
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();

    if (!form.first_name.trim() && !form.email.trim() && !form.whatsapp_phone.trim()) {
      toast.error("Informe ao menos o nome, o e-mail ou o WhatsApp do contato.");
      return;
    }

    const payload = {
      first_name: form.first_name.trim(),
      last_name: form.last_name.trim() || null,
      email: form.email.trim() || null,
      phone: form.phone.trim() || null,
      whatsapp_phone: form.whatsapp_phone.trim() || null,
      title: form.title.trim() || null,
      status: form.status,
      company_id: form.company_id === NO_COMPANY ? null : form.company_id,
      source: form.source.trim() || null,
    };

    // O aviso de telefone já apareceu e nada mudou: a segunda tentativa grava.
    if (!duplicate) {
      // Na edição, só confere o que mudou: o próprio e-mail ou telefone não acusa nada.
      // Cada número por si: mexer no telefone não confere o WhatsApp que ficou igual (e vice-versa).
      const emailMudou = !isEdit || chaveDoEmail(payload.email) !== chaveDoEmail(contact?.email);
      const telefoneMudou = !isEdit || semEspaco(payload.phone) !== semEspaco(contact?.phone);
      const whatsappMudou = !isEdit || semEspaco(payload.whatsapp_phone) !== semEspaco(contact?.whatsapp_phone);
      const email = emailMudou ? payload.email : null;
      const phone = telefoneMudou ? payload.phone : null;
      const whatsapp_phone = whatsappMudou ? payload.whatsapp_phone : null;

      if (email || phone || whatsapp_phone) {
        let achados: DuplicadoDoContato;
        try {
          achados = await checkDuplicate.mutateAsync({ email, phone, whatsapp_phone, excludeId: contact?.id });
        } catch {
          // Sem a checagem não dá para saber se o e-mail já é de outro contato: não grava.
          toast.error("Não deu para conferir se o contato já existe. Tente de novo.");
          return;
        }
        if (achados.porEmail) {
          setPorEmail(achados.porEmail);
          setDuplicate(null);
          return;
        }
        if (achados.porTelefone) {
          setPorEmail(null);
          setDuplicate(achados.porTelefone);
          return;
        }
      }
    }

    // Antes de gravar: a lista sabe que a recarga com o salvo é a que vem depois daqui.
    const desde = Date.now();
    try {
      if (isEdit && contact) {
        await updateContact.mutateAsync({ id: contact.id, ...payload });
        if (aoSalvar) aoSalvar({ id: contact.id, criado: false, desde });
        else toast.success("Contato atualizado.");
      } else {
        const criado = await createContact.mutateAsync(payload);
        if (aoSalvar) aoSalvar({ id: criado.id, criado: true, desde });
        else toast.success("Contato criado.");
      }
      onOpenChange(false);
    } catch (error) {
      toast.error(
        error instanceof Error
          ? `Não foi possível salvar: ${error.message}`
          : "Não foi possível salvar o contato. Tente novamente.",
      );
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] max-w-lg overflow-y-auto" data-testid="contact-dialog">
        <form onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle>{isEdit ? "Editar contato" : "Novo contato"}</DialogTitle>
            <DialogDescription>
              Nome, e-mail ou WhatsApp: ao menos um é necessário para identificar o contato.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-4 py-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="first_name">Nome</Label>
              <Input
                id="first_name"
                value={form.first_name}
                onChange={(e) => setForm({ ...form, first_name: e.target.value })}
                autoFocus
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="last_name">Sobrenome</Label>
              <Input
                id="last_name"
                value={form.last_name}
                onChange={(e) => setForm({ ...form, last_name: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="email">E-mail</Label>
              <Input
                id="email"
                type="email"
                value={form.email}
                onChange={(e) => setIdentityField("email", e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="phone">Telefone</Label>
              <Input
                id="phone"
                value={form.phone}
                onChange={(e) => setIdentityField("phone", e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="whatsapp_phone">WhatsApp</Label>
              <Input
                id="whatsapp_phone"
                placeholder="5511999999999"
                value={form.whatsapp_phone}
                onChange={(e) => setIdentityField("whatsapp_phone", e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="title">Cargo</Label>
              <Input
                id="title"
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="status">Status</Label>
              <Select
                value={form.status}
                onValueChange={(value) => setForm({ ...form, status: value as ContactStatus })}
              >
                <SelectTrigger id="status">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {STATUSES.map((status) => (
                    <SelectItem key={status} value={status}>
                      {CONTACT_STATUS_LABEL[status]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="company">Empresa</Label>
              <Select
                value={form.company_id}
                onValueChange={(value) => setForm({ ...form, company_id: value })}
              >
                <SelectTrigger id="company" data-testid="contact-company-select">
                  <SelectValue placeholder="Sem empresa" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_COMPANY}>Sem empresa</SelectItem>
                  {(companies ?? []).map((company) => (
                    <SelectItem key={company.id} value={company.id}>
                      {company.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="source">Origem</Label>
              <Input
                id="source"
                placeholder="Indicação, site, campanha…"
                value={form.source}
                onChange={(e) => setForm({ ...form, source: e.target.value })}
              />
            </div>
          </div>

          {porEmail && (
            <div
              role="alert"
              className="mb-4 flex items-start gap-2 rounded-lg border p-3 text-sm"
              style={{ borderColor: "var(--via-border)", color: "var(--via-text-body)" }}
              data-testid="contact-duplicate-email"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-via-coral" strokeWidth={1.5} aria-hidden />
              <div className="space-y-1">
                <p>
                  Já existe um contato com este e-mail:{" "}
                  <span className="font-medium" style={{ color: "var(--via-text-primary)" }}>
                    {nomeDoContato(porEmail)}
                  </span>
                  .
                </p>
                <Link
                  to={`/contacts/${porEmail.id}`}
                  onClick={() => onOpenChange(false)}
                  className="font-medium underline underline-offset-2"
                  style={{ color: "var(--via-text-primary)" }}
                  data-testid="contact-duplicate-open"
                >
                  Abrir o contato
                </Link>
              </div>
            </div>
          )}

          {duplicate && (
            <div
              role="alert"
              className="mb-4 flex items-start gap-2 rounded-lg border p-3 text-sm"
              style={{ borderColor: "var(--via-border)", color: "var(--via-text-body)" }}
              data-testid="contact-duplicate-alert"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-via-coral" strokeWidth={1.5} aria-hidden />
              <p>
                Já existe um contato com este telefone ou WhatsApp:{" "}
                <span className="font-medium" style={{ color: "var(--via-text-primary)" }}>
                  {nomeDoContato(duplicate)}
                </span>
                {duplicate.email ? ` (${duplicate.email})` : ""}. Confira antes de salvar. Se for a mesma
                pessoa, use "Verificar duplicatas" em Contatos para juntar os dois.
              </p>
            </div>
          )}

          {/* `scroll-mb-6`: ao rolar até o rodapé, a margem de baixo da janela continua à vista. */}
          <DialogFooter className="scroll-mb-6">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button ref={botaoSalvar} type="submit" disabled={isSaving} data-testid="contact-submit" data-via-event="salvar_contato">
              {isSaving
                ? "Salvando…"
                : duplicate
                  ? isEdit ? "Salvar mesmo assim" : "Criar mesmo assim"
                  : isEdit ? "Salvar" : "Criar contato"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
