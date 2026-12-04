import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { CalendarPlus, Unplug } from "lucide-react";
import {
  AreaTexto, Aviso, Botao, BotaoLink, Campo, Cartao, CartaoTopo, Chip, Esqueleto, Estado,
} from "@/components/via";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { classesCampo } from "@/components/via/Campo";
import { useAuth } from "@/hooks/useAuth";
import { useOrgMembers } from "@/hooks/useOrgMembers";
import { useMessageTemplates } from "@/hooks/useMessageTemplates";
import { useWhatsAppSetup } from "@/hooks/useWhatsAppConfig";
import { WEEKDAY_LABEL, useCalendarAction, useCalendarStatus, useSaveSchedulingPolicy, useSchedulingPolicy, type SchedulingPolicy } from "@/hooks/useAgenda";
import { fraseDoErroDoCalendario } from "@/lib/voltaDoOauth";
import { CampoDeEscolha, Interruptor, Variavel } from "./agenda/pecas";
import { s } from "./agenda/estilos";

const SEM_DONO = "__none__";
const SEM_TEMPLATE = "__none__";

type Politica = Omit<SchedulingPolicy, "org_id" | "updated_at">;
const PADRAO: Politica = {
  ai_enabled: false, default_duration_minutes: 30, buffer_minutes: 15, min_notice_minutes: 120, max_days_ahead: 60, weekdays: [1, 2, 3, 4, 5],
  start_time: "09:00", end_time: "18:00", require_literal_confirmation: true, default_owner_id: null, reminder_minutes_before: 1440,
  reminder_text: 'Oi {{contact.first_name}}! Passando para lembrar da nossa reunião "{{appointment.title}}" em {{appointment.when}}. Responda "confirmo" para confirmar ou me avise se precisar remarcar.',
  reminder_template_name: null, no_show_after_minutes: 15,
  no_show_text: "Oi {{contact.first_name}}, não conseguimos nos falar em {{appointment.when}}. Quer remarcar? Me diga um dia e horário que funcionem para você.",
};

function erro(e: unknown, padrao: string) {
  toast.error(e instanceof Error ? e.message : padrao);
}

/**
 * Configurações > Agenda: o calendário da pessoa (Nylas), as regras que a IA segue para
 * marcar reuniões e os textos de lembrete e de não comparecimento. As credenciais do
 * Nylas ficam em Integrações. O conteúdo começa nas seções: o título é da página do item.
 */
export default function AgendaSettings() {
  const { isAdmin } = useAuth();
  return (
    <div className={s.secoes} data-testid="agenda-settings">
      <CalendarioDoUsuario />
      {isAdmin && <PoliticaDeAgenda />}
    </div>
  );
}

function CalendarioDoUsuario() {
  const { isAdmin } = useAuth();
  const { data: status, isLoading } = useCalendarStatus();
  const acao = useCalendarAction();
  const [params, setParams] = useSearchParams();
  const [confirmando, setConfirmando] = useState(false);

  // A volta do Nylas com code é terminada pela VoltaDoOauth (App.tsx); aqui
  // só o erro da volta, em frase (o código cru não diz nada a quem lê).
  useEffect(() => {
    const falha = params.get("calendar_error");
    if (!falha) return;
    toast.error(fraseDoErroDoCalendario(falha));
    const proximos = new URLSearchParams(params);
    proximos.delete("calendar_error");
    setParams(proximos, { replace: true });
  }, [params, setParams]);

  const conectar = async () => {
    try {
      const r = await acao.mutateAsync({ action: "connect", app_origin: window.location.origin });
      if (r.url) window.location.assign(r.url);
    } catch (e) {
      erro(e, "Não foi possível iniciar a conexão.");
    }
  };

  // Sem aviso de sucesso: o estado vira "Não conectado" na hora, e isso já diz que deu certo.
  const desconectar = () => {
    acao.mutateAsync({ action: "disconnect" }).catch((e) => erro(e, "Não foi possível desconectar o calendário."));
  };

  const integracao = status?.integration ?? null;
  const semCredenciais = !isLoading && !status?.credentials_ready;

  const botao = isLoading ? null : integracao ? (
    <Botao
      variante="contorno"
      tamanho="compacto"
      icone={<Unplug size={18} strokeWidth={1.5} />}
      onClick={() => setConfirmando(true)}
      data-testid="calendar-disconnect"
    >
      Desconectar
    </Botao>
  ) : (
    <Botao
      tamanho="compacto"
      icone={<CalendarPlus size={18} strokeWidth={1.5} />}
      onClick={conectar}
      carregando={acao.isPending}
      disabled={!status?.credentials_ready}
      data-testid="calendar-connect"
    >
      Conectar meu calendário
    </Botao>
  );

  return (
    <Cartao ariaLabelledby="agenda-calendario-titulo" data-testid="agenda-calendar">
      <CartaoTopo
        id="agenda-calendario-titulo"
        titulo="Seu calendário"
        apoio="Google Calendar ou Outlook. As reuniões marcadas aqui entram nele com sala de vídeo, e os horários ocupados ficam fora do alcance da IA."
        acao={botao}
      />
      {isLoading ? (
        <Esqueleto forma="texto" largura="40%" rotulo="Carregando o calendário" />
      ) : (
        <div className={s.situacao}>
          {integracao ? (
            <>
              <Estado tom="sucesso" rotulo="Conectado" />
              {integracao.account_email ? <span className={s.conta}>{integracao.account_email}</span> : null}
            </>
          ) : (
            <Estado tom="neutro" rotulo="Não conectado" />
          )}
        </div>
      )}
      {integracao?.last_error ? (
        <Aviso tom="atencao" compacto>
          {integracao.last_error}
        </Aviso>
      ) : null}
      {integracao ? (
        <Interruptor
          id="agenda-sala-de-video"
          rotulo="Criar sala de vídeo nas reuniões"
          ligado={integracao.create_meet}
          aoMudar={(v) => {
            acao.mutateAsync({ action: "update", create_meet: v }).catch((e) => erro(e, "Não foi possível mudar a sala de vídeo."));
          }}
        />
      ) : null}
      {semCredenciais ? (
        <Aviso
          tom="info"
          compacto
          acao={
            isAdmin ? (
              <BotaoLink
                to="/settings/integrations?integration=nylas"
                variante="contorno"
                tamanho="compacto"
                data-testid="agenda-abrir-integracoes"
              >
                Cadastrar em Integrações
              </BotaoLink>
            ) : undefined
          }
        >
          {isAdmin ? "Falta cadastrar as credenciais do Nylas da empresa." : "Peça a um administrador para cadastrar as credenciais do Nylas."}
        </Aviso>
      ) : null}

      <AlertDialog open={confirmando} onOpenChange={setConfirmando}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Desconectar o calendário?</AlertDialogTitle>
            <AlertDialogDescription>
              As reuniões novas deixam de entrar no seu calendário, e a IA deixa de ver os horários ocupados nele. Para voltar, conecte de novo.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Voltar</AlertDialogCancel>
            <AlertDialogAction onClick={desconectar} data-testid="calendar-disconnect-confirmar">
              Desconectar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Cartao>
  );
}

function PoliticaDeAgenda() {
  const { data: salvo, isLoading } = useSchedulingPolicy();
  const salvar = useSaveSchedulingPolicy();
  const { data: membros } = useOrgMembers();
  const { data: setup } = useWhatsAppSetup();
  const { data: templates } = useMessageTemplates();
  const [p, setP] = useState<Politica>(PADRAO);

  useEffect(() => {
    if (salvo) {
      const { org_id: _o, updated_at: _u, ...resto } = salvo;
      setP({ ...PADRAO, ...resto });
    }
  }, [salvo]);

  const canalOficial = !!setup?.temProvedorOficial;
  const aprovados = ((templates as { templates?: { name: string; status: string }[] } | undefined)?.templates ?? []).filter((t) => t.status === "APPROVED");
  const num = (v: string, fallback: number) => (Number.isFinite(Number(v)) && v !== "" ? Number(v) : fallback);

  // Fica o aviso: nada na tela muda ao salvar um formulário.
  const gravar = async () => {
    try {
      await salvar.mutateAsync(p);
      toast.success("Regras da agenda salvas.");
    } catch (e) {
      erro(e, "Não foi possível salvar.");
    }
  };

  const topo = (
    <CartaoTopo
      id="agenda-politica-titulo"
      titulo="Reuniões marcadas pela IA"
      apoio="Com a opção ligada, a IA consulta horários e marca, remarca e cancela reuniões na conversa, dentro destas regras."
    />
  );

  if (isLoading) {
    return (
      <Cartao ariaLabelledby="agenda-politica-titulo">
        {topo}
        <Esqueleto forma="bloco" altura={240} rotulo="Carregando as regras da agenda" />
      </Cartao>
    );
  }

  return (
    <Cartao ariaLabelledby="agenda-politica-titulo" data-testid="agenda-policy">
      {topo}
      <div>
        <Interruptor
          id="pol-ia"
          rotulo="A IA pode marcar reuniões na conversa"
          ligado={p.ai_enabled}
          aoMudar={(v) => setP({ ...p, ai_enabled: v })}
          testId="policy-ai-enabled"
        />
        <Interruptor
          id="pol-confirmacao"
          rotulo="Só agir depois que o cliente confirmar com as próprias palavras"
          dica="Recomendado: evita marcar o que o cliente só sugeriu."
          ligado={p.require_literal_confirmation}
          aoMudar={(v) => setP({ ...p, require_literal_confirmation: v })}
        />
      </div>

      <div className={s.grade} data-colunas="2">
        <CampoDeEscolha id="pol-dono" rotulo="Responsável pelas reuniões da IA">
          <Select value={p.default_owner_id ?? SEM_DONO} onValueChange={(v) => setP({ ...p, default_owner_id: v === SEM_DONO ? null : v })}>
            <SelectTrigger id="pol-dono" className={classesCampo.gatilho} data-testid="policy-owner"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={SEM_DONO}>Sem responsável (só a agenda da empresa)</SelectItem>
              {(membros ?? []).map((m) => <SelectItem key={m.id} value={m.id}>{m.full_name}</SelectItem>)}
            </SelectContent>
          </Select>
        </CampoDeEscolha>
        <Campo
          id="pol-dur"
          rotulo="Duração de cada reunião (minutos)"
          type="number"
          inputMode="numeric"
          min={15}
          max={240}
          value={p.default_duration_minutes}
          onChange={(e) => setP({ ...p, default_duration_minutes: num(e.target.value, 30) })}
        />
        <Campo
          id="pol-buffer"
          rotulo="Intervalo entre reuniões (minutos)"
          type="number"
          inputMode="numeric"
          min={0}
          max={120}
          value={p.buffer_minutes}
          onChange={(e) => setP({ ...p, buffer_minutes: num(e.target.value, 15) })}
        />
        <Campo
          id="pol-notice"
          rotulo="Antecedência mínima (minutos)"
          type="number"
          inputMode="numeric"
          min={0}
          max={10080}
          value={p.min_notice_minutes}
          onChange={(e) => setP({ ...p, min_notice_minutes: num(e.target.value, 120) })}
          data-testid="policy-notice"
        />
        <Campo
          id="pol-ahead"
          rotulo="Marcar até quantos dias à frente"
          type="number"
          inputMode="numeric"
          min={1}
          max={365}
          value={p.max_days_ahead}
          onChange={(e) => setP({ ...p, max_days_ahead: num(e.target.value, 60) })}
        />
        <div className={s.grade} data-colunas="2">
          <Campo
            id="pol-inicio"
            rotulo="Início do expediente"
            type="time"
            value={p.start_time.slice(0, 5)}
            onChange={(e) => setP({ ...p, start_time: e.target.value })}
          />
          <Campo
            id="pol-fim"
            rotulo="Fim do expediente"
            type="time"
            value={p.end_time.slice(0, 5)}
            onChange={(e) => setP({ ...p, end_time: e.target.value })}
          />
        </div>
      </div>

      <fieldset className={s.grupo}>
        <legend className={s.rotulo}>Dias de atendimento</legend>
        <div className={s.dias}>
          {WEEKDAY_LABEL.map((nome, i) => {
            const ativo = p.weekdays.includes(i);
            return (
              <Chip
                key={nome}
                rotulo={nome}
                selecionado={ativo}
                aoClicar={() => setP({ ...p, weekdays: ativo ? p.weekdays.filter((d) => d !== i) : [...p.weekdays, i].sort() })}
              />
            );
          })}
        </div>
      </fieldset>

      <section className={s.subsecao} aria-labelledby="agenda-lembrete-titulo" data-testid="agenda-lembrete">
        <CartaoTopo
          id="agenda-lembrete-titulo"
          nivel={3}
          titulo="Lembrete e não comparecimento"
          apoio={
            <>
              Vão pelo WhatsApp do contato (ou por e-mail, se ele não tem WhatsApp). Nos textos, use{" "}
              <Variavel nome="contact.first_name" />, <Variavel nome="appointment.title" /> e{" "}
              <Variavel nome="appointment.when" />.
            </>
          }
        />
        <div className={s.grade} data-colunas="2">
          <Campo
            id="pol-rem"
            rotulo="Lembrar quantos minutos antes"
            dica="Com 0, o lembrete não sai."
            type="number"
            inputMode="numeric"
            min={0}
            max={10080}
            value={p.reminder_minutes_before}
            onChange={(e) => setP({ ...p, reminder_minutes_before: num(e.target.value, 1440) })}
            data-testid="policy-reminder"
          />
          <Campo
            id="pol-ns"
            rotulo="Marcar como não compareceu depois de (minutos)"
            dica="Contados a partir do início da reunião."
            type="number"
            inputMode="numeric"
            min={5}
            max={240}
            value={p.no_show_after_minutes}
            onChange={(e) => setP({ ...p, no_show_after_minutes: num(e.target.value, 15) })}
            data-testid="policy-noshow"
          />
        </div>
        {canalOficial && (
          <CampoDeEscolha
            id="pol-modelo"
            rotulo="Modelo aprovado para o lembrete"
            dica="Pelo WhatsApp da Meta ou do Zernio, o lembrete só sai com um modelo aprovado."
          >
            <Select value={p.reminder_template_name ?? SEM_TEMPLATE} onValueChange={(v) => setP({ ...p, reminder_template_name: v === SEM_TEMPLATE ? null : v })}>
              <SelectTrigger id="pol-modelo" className={classesCampo.gatilho}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={SEM_TEMPLATE}>Nenhum (o lembrete não sai pelo WhatsApp)</SelectItem>
                {aprovados.map((t) => <SelectItem key={t.name} value={t.name}>{t.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </CampoDeEscolha>
        )}
        <AreaTexto
          id="pol-rem-text"
          rotulo="Texto do lembrete"
          linhas={3}
          value={p.reminder_text}
          onChange={(e) => setP({ ...p, reminder_text: e.target.value })}
          data-testid="policy-reminder-text"
        />
        <AreaTexto
          id="pol-ns-text"
          rotulo="Texto quando o contato não comparece"
          linhas={3}
          value={p.no_show_text}
          onChange={(e) => setP({ ...p, no_show_text: e.target.value })}
        />
      </section>

      <div className={s.botoes}>
        <Botao onClick={gravar} carregando={salvar.isPending} data-testid="policy-save">
          Salvar regras da agenda
        </Botao>
      </div>
    </Cartao>
  );
}
