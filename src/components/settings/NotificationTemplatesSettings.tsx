import { useEffect, useState } from "react";
import { toast } from "sonner";
import { RotateCcw } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { AreaTexto, Aviso, Botao, Campo, Cartao, CartaoTopo, Esqueleto } from "@/components/via";
import { classesCampo } from "@/components/via/Campo";
import {
  NOTIFICATION_EVENTS, renderizarModelo, useNotificationTemplates, useResetNotificationTemplate,
  useSaveNotificationTemplate, type NotificationTemplate,
} from "@/hooks/useNotificationTemplates";

const VARIAVEIS = ["{{title}}", "{{body}}", "{{user.first_name}}", "{{link}}"];
const EXEMPLO = {
  title: "Negócio atribuído a você",
  body: 'O negócio "Proposta Empresa X" agora é seu.',
  "user.first_name": "Ana",
  link: "https://seu-crm.com.br/deals/123",
};

const TITULO_DO_BLOCO = "text-sm font-medium text-[color:var(--via-tinta)]";
const APOIO = "text-sm text-[color:var(--via-tinta-2)]";

function Topo() {
  return (
    <CartaoTopo
      nivel={2}
      id="notificacoes-modelos-titulo"
      titulo="Modelos dos avisos"
      apoio="O texto de cada aviso no app, no e-mail e no WhatsApp."
    />
  );
}

/**
 * Configurações › Notificações › Modelos: o texto de cada evento no app, no
 * e-mail e no WhatsApp. {{title}} e {{body}} são o que o CRM monta para o
 * evento; o modelo decide como isso aparece em cada canal. "Salvar modelo"
 * avisa (nada mais na tela muda); restaurar o padrão apaga o texto
 * personalizado, por isso pede confirmação, e não avisa: os campos voltam na hora.
 */
export default function NotificationTemplatesSettings() {
  const { data: modelos, isLoading, error } = useNotificationTemplates();
  const salvar = useSaveNotificationTemplate();
  const restaurar = useResetNotificationTemplate();
  const [evento, setEvento] = useState(NOTIFICATION_EVENTS[0].type);
  const [form, setForm] = useState<NotificationTemplate | null>(null);
  const [confirmandoRestaurar, setConfirmandoRestaurar] = useState(false);

  const atual = (modelos ?? []).find((m) => m.event_type === evento) ?? null;
  useEffect(() => {
    setForm(atual ? { ...atual } : null);
  }, [atual]);

  const gravar = async () => {
    if (!form) return;
    try {
      await salvar.mutateAsync(form);
      toast.success("Modelo salvo.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível salvar.");
    }
  };

  const voltarPadrao = async () => {
    try {
      await restaurar.mutateAsync(evento);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível restaurar.");
    }
  };

  if (error) {
    return (
      <Cartao ariaLabelledby="notificacoes-modelos-titulo">
        <Topo />
        <Aviso tom="erro" titulo="Não foi possível carregar os modelos">
          {error instanceof Error ? error.message : "Tente de novo em instantes."}
        </Aviso>
      </Cartao>
    );
  }
  if (isLoading || !form) {
    return (
      <Cartao ariaLabelledby="notificacoes-modelos-titulo">
        <Topo />
        <Esqueleto forma="bloco" altura={48} largura={320} rotulo="Carregando os modelos" />
        <Esqueleto forma="bloco" altura={160} />
      </Cartao>
    );
  }

  const meta = NOTIFICATION_EVENTS.find((e) => e.type === evento)!;

  return (
    <Cartao ariaLabelledby="notificacoes-modelos-titulo" data-testid="notification-templates">
      <Topo />

      <div className="grid gap-2">
        <div className={classesCampo.campo}>
          <label htmlFor="template-event" className={classesCampo.rotulo}>Aviso</label>
          <Select value={evento} onValueChange={setEvento}>
            <SelectTrigger id="template-event" className={`${classesCampo.gatilho} w-full sm:w-80`} aria-label="Aviso do modelo" data-testid="template-event">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {NOTIFICATION_EVENTS.map((e) => (
                <SelectItem key={e.type} value={e.type}>{e.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <p className={APOIO} data-testid="template-origem">
          {meta.description} {form.personalizado ? "Modelo personalizado." : "Usando o padrão."}
        </p>
      </div>

      <p className={APOIO}>
        Campos que você pode usar: {VARIAVEIS.join(", ")}. "title" e "body" são o título e o texto que o CRM monta
        para o aviso; "link" abre o item no CRM.
      </p>

      <div className="grid gap-4 lg:grid-cols-2">
        <Cartao as="div" tom="canvas" recheio="compacto">
          <h3 className={TITULO_DO_BLOCO}>No app</h3>
          <Campo
            id="tpl-title"
            rotulo="Título"
            value={form.title_template}
            onChange={(e) => setForm({ ...form, title_template: e.target.value })}
            data-testid="template-title"
          />
          <AreaTexto id="tpl-body" rotulo="Texto" linhas={2} value={form.body_template} onChange={(e) => setForm({ ...form, body_template: e.target.value })} />
          <h3 className={`${TITULO_DO_BLOCO} pt-2`}>WhatsApp</h3>
          <AreaTexto
            id="tpl-wpp"
            rotulo="Mensagem"
            dica="Pelo Evolution, sai assim. Pela Meta e pelo Zernio, vai dentro do modelo aprovado abaixo."
            linhas={3}
            value={form.whatsapp_text}
            onChange={(e) => setForm({ ...form, whatsapp_text: e.target.value })}
          />
          <Campo
            id="tpl-wpp-template"
            rotulo="Nome do modelo aprovado pela Meta"
            dica="Para o WhatsApp oficial e o Zernio. O modelo precisa ter uma variável, que recebe a mensagem."
            value={form.whatsapp_template_name ?? ""}
            onChange={(e) => setForm({ ...form, whatsapp_template_name: e.target.value })}
            placeholder="aviso_crm"
          />
        </Cartao>

        <Cartao as="div" tom="canvas" recheio="compacto">
          <h3 className={TITULO_DO_BLOCO}>E-mail</h3>
          <Campo id="tpl-subject" rotulo="Assunto" value={form.email_subject} onChange={(e) => setForm({ ...form, email_subject: e.target.value })} />
          <AreaTexto
            id="tpl-html"
            rotulo="Texto do e-mail"
            dica="Aceita HTML simples, como negrito e links."
            linhas={6}
            value={form.email_html}
            onChange={(e) => setForm({ ...form, email_html: e.target.value })}
          />
        </Cartao>
      </div>

      <Cartao as="div" tom="canvas" recheio="compacto" data-testid="template-preview">
        <h3 className={TITULO_DO_BLOCO}>Prévia com dados de exemplo</h3>
        <p className="text-sm text-[color:var(--via-tinta)]">
          <strong>{renderizarModelo(form.title_template, EXEMPLO)}</strong>
          <br />{renderizarModelo(form.body_template, EXEMPLO)}
        </p>
        <p className="whitespace-pre-wrap text-xs text-[color:var(--via-tinta-2)]">
          WhatsApp: {renderizarModelo(form.whatsapp_text, EXEMPLO)}
        </p>
        <p className="text-xs text-[color:var(--via-tinta-2)]">
          E-mail: {renderizarModelo(form.email_subject, EXEMPLO)}
        </p>
      </Cartao>

      <div className="flex flex-wrap gap-2">
        <Botao onClick={gravar} carregando={salvar.isPending} data-testid="template-save">
          Salvar modelo
        </Botao>
        <Botao
          variante="contorno"
          icone={<RotateCcw size={18} strokeWidth={1.5} />}
          onClick={() => setConfirmandoRestaurar(true)}
          disabled={!form.personalizado || restaurar.isPending}
          data-testid="template-reset"
        >
          Restaurar padrão
        </Botao>
      </div>

      <AlertDialog open={confirmandoRestaurar} onOpenChange={setConfirmandoRestaurar}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Restaurar o modelo padrão?</AlertDialogTitle>
            <AlertDialogDescription>
              O texto personalizado de "{meta.label}" sai nos três canais e volta o texto padrão.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Voltar</AlertDialogCancel>
            <AlertDialogAction onClick={() => void voltarPadrao()} data-testid="template-reset-confirmar">
              Restaurar padrão
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Cartao>
  );
}
