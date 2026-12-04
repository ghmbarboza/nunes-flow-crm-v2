import { useAuth } from "@/hooks/useAuth";
import { useOrganization } from "@/hooks/useSetup";
import { NotificationBell } from "@/components/notifications/NotificationBell";
import { Marca } from "@/components/Marca";
import { Avatar } from "@/components/via";
import { MenuDaConta } from "./MenuDaConta";
import { nomeDaEmpresa } from "./areas";
import s from "./Casca.module.css";

/**
 * O topo do celular (abaixo de 900 px): a marca, o sino e o avatar, que abre um
 * menu com o tour e "Sair". No computador não há topo: o botão de recolher, a
 * conta e o sino moram no menu lateral (MenuLateral), e a tela começa no
 * cabeçalho dela.
 */
export function Topo() {
  const { profile, isAdmin } = useAuth();
  const { data: organizacao } = useOrganization();

  const nome = profile?.full_name?.trim() || "Você";
  const meta = `${isAdmin ? "Admin" : "Equipe"} · ${nomeDaEmpresa(organizacao?.name)}`;

  return (
    <header id="topo" className={s.topo} data-identidade="via" data-testid="topo">
      <div className={s.topoMarca}>
        <Marca className={s.marcaCelular} testId="topo-marca" />
      </div>

      <div className={s.topoDir}>
        <div className={s.sino}>
          <NotificationBell />
        </div>

        {/* O tour e o Sair moram no menu da conta: o topo fica com o sino e o avatar. */}
        <div className={s.contaCelular}>
          <MenuDaConta lado="bottom" alinhamento="end" cabecalho={{ nome, meta }} prefixo="topo">
            <button type="button" className={s.contaGatilho} aria-label={`Conta de ${nome}`} data-testid="topo-conta">
              <Avatar nome={nome} src={profile?.avatar_url} tamanho="m" />
            </button>
          </MenuDaConta>
        </div>
      </div>
    </header>
  );
}
