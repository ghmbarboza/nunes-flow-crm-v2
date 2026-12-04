import { Outlet } from "react-router-dom";
import { SidebarProvider, useSidebar } from "@/components/ui/sidebar";
import { useNotificationsRealtime } from "@/hooks/useNotifications";
import { MenuLateral } from "./MenuLateral";
import { Topo } from "./Topo";
import { Dock } from "./Dock";
import { Chegada } from "./Chegada";
import { TourDaPlataforma } from "./tour/TourDaPlataforma";
import s from "./Casca.module.css";

/**
 * A casca da plataforma: menu, topo, dock do celular e a área da tela.
 *
 * É uma rota de layout (App.tsx): monta uma vez e fica montada enquanto a
 * pessoa navega entre as telas internas. Por isso a chegada do onboarding
 * (a plataforma abrindo do canto), o tour e o botão do canto atravessam a
 * troca de rota sem piscar. As telas continuam embrulhadas no `AppShell`,
 * que agora só repassa o conteúdo.
 *
 * O `SidebarProvider` fica por compatibilidade: o modo foco do WhatsApp
 * recolhe o menu por `useSidebar().setOpen(false)`, e o menu novo lê o
 * mesmo estado (recolhido = trilho de 72 px só com ícones).
 *
 * No computador a casca tem a altura da tela e o `<main>` rola por dentro;
 * no celular a página rola e o dock fica fixo embaixo. `--casca-topo` (a
 * altura do topo) é declarado aqui para as telas que calculam a própria altura.
 *
 * A identidade nova (`data-identidade="via"`) vale na moldura, não no
 * `<main>`: as telas internas mudam na fase 2.
 */
export function CascaLayout() {
  return (
    <SidebarProvider className={s.provedor}>
      <Chegada>
        <Moldura />
      </Chegada>
      <TourDaPlataforma />
    </SidebarProvider>
  );
}

function Moldura() {
  const { open } = useSidebar();
  // O sino aparece em dois lugares (menu no computador, topo no celular); o canal
  // de notificações é um só e fica aqui, na casca, que nunca desmonta.
  useNotificationsRealtime();
  return (
    <div className={s.casca} data-testid="casca" data-recolhido={open ? undefined : ""}>
      <MenuLateral />
      <div className={s.coluna}>
        <Topo />
        <main id="conteudo" className={s.main} tabIndex={-1}>
          <div className={s.conteudo}>
            <Outlet />
          </div>
        </main>
      </div>
      <Dock />
    </div>
  );
}
