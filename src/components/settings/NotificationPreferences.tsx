import { toast } from "sonner";
import { Switch } from "@/components/ui/switch";
import { Aviso, Esqueleto, type Classes } from "@/components/via";
import {
  useNotificationPreferences,
  useSaveNotificationPreference,
  type ChannelPrefs,
} from "@/hooks/useNotifications";
import { NOTIFICATION_EVENTS } from "@/hooks/useNotificationTemplates";
import estilos from "./notificacoes/Notificacoes.module.css";

const s = estilos as Classes<"cabecalho" | "lista" | "linha" | "evento" | "descricao" | "canais" | "canal" | "nomeDoCanal">;

const EVENTS = NOTIFICATION_EVENTS;

/** `frase` completa o nome que o leitor de tela ouve: "Negócio ganho, por e-mail" (sem travessão, CFG-20). */
const CHANNELS: { key: keyof ChannelPrefs; label: string; frase: string }[] = [
  { key: "channel_in_app", label: "No app", frase: "no app" },
  { key: "channel_email", label: "E-mail", frase: "por e-mail" },
  { key: "channel_whatsapp", label: "WhatsApp", frase: "pelo WhatsApp" },
];

const DEFAULTS: ChannelPrefs = {
  channel_in_app: true,
  channel_email: false,
  channel_whatsapp: false,
};

/** O nome do interruptor de um aviso num canal, para o leitor de tela. */
function nomeDoInterruptor(evento: string, canal: keyof ChannelPrefs): string {
  const c = CHANNELS.find((x) => x.key === canal);
  return `${evento}, ${c?.frase ?? canal}`;
}

/**
 * Notificações › O que você recebe: um interruptor por aviso e canal. Fica dentro
 * do cartão da seção (NotificationsTab); grava na hora, sem aviso de sucesso (o
 * interruptor mostra o resultado).
 */
export default function NotificationPreferences() {
  const { data: prefs, isLoading, error } = useNotificationPreferences();
  const save = useSaveNotificationPreference();

  const currentFor = (eventType: string): ChannelPrefs => {
    const row = (prefs ?? []).find((p) => p.event_type === eventType);
    if (!row) return DEFAULTS;
    return {
      channel_in_app: row.channel_in_app,
      channel_email: row.channel_email,
      channel_whatsapp: row.channel_whatsapp,
    };
  };

  const toggle = async (eventType: string, channel: keyof ChannelPrefs, value: boolean) => {
    const next = { ...currentFor(eventType), [channel]: value };
    try {
      await save.mutateAsync({ eventType, ...next });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível salvar a preferência.");
    }
  };

  if (error) {
    return (
      <Aviso tom="erro" titulo="Não foi possível carregar as preferências">
        {error instanceof Error ? error.message : "Tente de novo em instantes."}
      </Aviso>
    );
  }

  return (
    <div>
      <div className={s.cabecalho} aria-hidden="true">
        <span>Aviso</span>
        <span className={s.canais}>
          {CHANNELS.map((c) => (
            <span key={c.key} className={s.canal}>{c.label}</span>
          ))}
        </span>
      </div>

      {isLoading ? (
        <div className="grid gap-3 pt-3">
          <Esqueleto forma="bloco" altura={44} rotulo="Carregando as preferências" />
          <Esqueleto forma="bloco" altura={44} />
          <Esqueleto forma="bloco" altura={44} />
        </div>
      ) : (
        <ul className={s.lista} data-testid="notifications-preferences">
          {EVENTS.map((ev) => {
            const cur = currentFor(ev.type);
            return (
              <li key={ev.type} className={s.linha}>
                <div className="min-w-0">
                  <p className={s.evento}>{ev.label}</p>
                  <p className={s.descricao}>{ev.description}</p>
                </div>
                <div className={s.canais}>
                  {CHANNELS.map((c) => (
                    <div key={c.key} className={s.canal}>
                      <Switch
                        checked={cur[c.key]}
                        onCheckedChange={(v) => toggle(ev.type, c.key, v)}
                        aria-label={nomeDoInterruptor(ev.label, c.key)}
                      />
                      <span className={s.nomeDoCanal} aria-hidden="true">{c.label}</span>
                    </div>
                  ))}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
