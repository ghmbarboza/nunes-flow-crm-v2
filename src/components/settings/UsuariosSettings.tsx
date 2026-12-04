import EquipeSettings from "./EquipeSettings";
import SecuritySettings from "./SecuritySettings";
import { Cartao, CartaoTopo } from "@/components/via";
import { useAuth } from "@/hooks/useAuth";

/**
 * Usuários (/settings/team): a equipe, o atendimento agora e, por último, as
 * regras de acesso da empresa (a antiga aba Segurança; o link antigo leva a
 * `#seguranca`, que a página rola até a vista).
 */
export default function UsuariosSettings() {
  const { isAdmin } = useAuth();
  return (
    <div className="grid gap-6">
      <EquipeSettings />
      {isAdmin && (
        <Cartao id="seguranca" ariaLabelledby="seguranca-titulo" data-testid="settings-secao-seguranca">
          <CartaoTopo
            nivel={2}
            id="seguranca-titulo"
            titulo="Segurança e acesso"
            apoio="Como novas pessoas entram na plataforma e quais e-mails podem se cadastrar."
          />
          <SecuritySettings />
        </Cartao>
      )}
    </div>
  );
}
