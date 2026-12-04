import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Aviso, Cartao, CartaoTopo, Esqueleto, type Classes } from "@/components/via";
import { classesCampo } from "@/components/via/Campo";
import {
  podeIniciarConversa, rotuloDaConta, useChannelAccounts, useSetNotificationsAccount,
} from "@/hooks/useChannelAccounts";
import estilos from "./notificacoes/Notificacoes.module.css";

const s = estilos as Classes<"link" | "apoio">;

const AUTOMATICO = "__auto__";

/**
 * Notificações › Número dos avisos (admin): por qual número saem os avisos de
 * WhatsApp para a equipe e os lembretes de reunião ao contato. "Automático"
 * segue a regra do backend (primeiro número que pode iniciar conversa, na
 * ordem Evolution > Meta > Zernio). Sem aviso de sucesso: o seletor mostra o
 * número escolhido.
 */
export function NotificationsAccountSelect() {
  const { data: contas, isLoading } = useChannelAccounts();
  const definir = useSetNotificationsAccount();
  const whatsapp = (contas ?? []).filter((c) => c.is_active && c.channel === "whatsapp");
  const atual = whatsapp.find((c) => c.notifications_default)?.id ?? AUTOMATICO;
  // No automático só sai aviso por número que pode iniciar conversa. Com todos
  // "Só responde" (o padrão de número novo), nenhum aviso de WhatsApp sai.
  const semRemetente = atual === AUTOMATICO && whatsapp.length > 0 && !whatsapp.some(podeIniciarConversa);

  const trocar = async (valor: string) => {
    try {
      await definir.mutateAsync(valor === AUTOMATICO ? null : valor);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível salvar.");
    }
  };

  return (
    <Cartao ariaLabelledby="notificacoes-numero-titulo" data-testid="notifications-account">
      <CartaoTopo
        nivel={2}
        id="notificacoes-numero-titulo"
        titulo="Número dos avisos"
        apoio="Vale para a empresa toda: avisos à equipe, lembretes de reunião e aviso de não comparecimento."
      />
      {isLoading ? (
        <Esqueleto forma="bloco" altura={64} rotulo="Carregando os números" />
      ) : whatsapp.length === 0 ? (
        <p className={s.apoio}>
          Nenhum número de WhatsApp conectado. Conecte um em{" "}
          <Link to="/settings/canais" className={s.link}>Configurações › Canais</Link>.
        </p>
      ) : (
        <>
          <div className={classesCampo.campo}>
            <label htmlFor="notifications-account-select" className={classesCampo.rotulo}>
              Número que envia os avisos de WhatsApp
            </label>
            <Select value={atual} onValueChange={trocar} disabled={definir.isPending}>
              <SelectTrigger id="notifications-account-select" className={`${classesCampo.gatilho} sm:max-w-md`} aria-label="Número que envia os avisos">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={AUTOMATICO}>Automático (primeiro número que pode iniciar conversa)</SelectItem>
                {whatsapp.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {rotuloDaConta(c)}{podeIniciarConversa(c) ? "" : " (só responde)"}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {semRemetente && (
            <div data-testid="notifications-account-sem-remetente">
              <Aviso tom="atencao" compacto>
                Hoje nenhum aviso sai pelo WhatsApp: todos os números estão como “Só responde”. Escolha um número
                acima ou mude o papel de um deles em{" "}
                <Link to="/settings/canais" className={s.link}>Configurações › Canais</Link>.
              </Aviso>
            </div>
          )}
        </>
      )}
    </Cartao>
  );
}
