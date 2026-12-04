import { Link, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Cartao, CartaoTopo, Segmentado, type Classes } from "@/components/via";
import NotificationPreferences from "@/components/settings/NotificationPreferences";
import NotificationTemplatesSettings from "@/components/settings/NotificationTemplatesSettings";
import { NotificationsAccountSelect } from "@/components/settings/NotificationsAccountSelect";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import estilos from "./notificacoes/Notificacoes.module.css";

const s = estilos as Classes<"link" | "apoio">;

const SECOES = ["preferencias", "modelos"] as const;
type Secao = (typeof SECOES)[number];

/**
 * Configurações › Notificações: Preferências (o que cada pessoa recebe e por
 * onde, e o número que envia os avisos) e Modelos (o texto de cada aviso, por
 * empresa). A escolha fica no endereço: ?secao=modelos abre os modelos. O
 * telefone dos avisos se cadastra em Seu perfil.
 */
export default function NotificationsTab() {
  const [params, setParams] = useSearchParams();
  const alvo = params.get("secao");
  const { user, isAdmin } = useAuth();
  // Modelos é só do administrador: para os outros, a página é sempre a das preferências.
  const secao: Secao = isAdmin && (SECOES as readonly string[]).includes(alvo ?? "") ? (alvo as Secao) : "preferencias";
  const { data: telefone } = useQuery({
    queryKey: ["profile-phone", user?.id],
    enabled: !!user,
    queryFn: async () => {
      const { data } = await supabase.from("profiles").select("phone").eq("id", user!.id).maybeSingle();
      return (data?.phone as string | null) ?? null;
    },
  });

  const trocar = (valor: Secao) => {
    const proximos = new URLSearchParams(params);
    proximos.set("secao", valor);
    setParams(proximos, { replace: true });
  };

  const perfil = <Link to="/settings/perfil" className={s.link}>Seu perfil</Link>;

  return (
    <div className="grid gap-6">
      {isAdmin && (
        <Segmentado<Secao>
          rotulo="Notificações"
          valor={secao}
          aoMudar={trocar}
          // Filho de uma grade: sem isto, o seletor estica a largura toda.
          className="justify-self-start"
          opcoes={[
            { valor: "preferencias", rotulo: "Preferências", testId: "notifications-section" },
            { valor: "modelos", rotulo: "Modelos", testId: "notifications-section" },
          ]}
        />
      )}

      {secao === "preferencias" ? (
        <>
          <Cartao ariaLabelledby="notificacoes-preferencias-titulo">
            <CartaoTopo
              nivel={2}
              id="notificacoes-preferencias-titulo"
              titulo="O que você recebe"
              apoio="Para cada aviso, escolha se ele chega no app, por e-mail ou pelo WhatsApp."
            />
            <p className={s.apoio} data-testid="notifications-phone-hint">
              Avisos por WhatsApp vão para o seu telefone{telefone ? ` (${telefone})` : ""}.{" "}
              {telefone ? <>Alterar em {perfil}.</> : <>Cadastre o seu número em {perfil} para receber.</>}{" "}
              Avisos por e-mail saem pela conta configurada em{" "}
              <Link to="/settings/email" className={s.link}>E-mail</Link>.
            </p>
            <NotificationPreferences />
          </Cartao>
          {isAdmin && <NotificationsAccountSelect />}
        </>
      ) : (
        <NotificationTemplatesSettings />
      )}
    </div>
  );
}
