import type { ReactNode } from "react";
import { ShieldAlert } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";

/**
 * Configurações é só de admin (app_role), como antes da casca. A rota de layout já
 * passou pelo `ProtectedRoute` (sessão, aprovação, setup), então aqui só o papel conta.
 * Quem é da equipe vê o aviso dentro da casca, do tamanho do conteúdo (sem a altura
 * da tela inteira, que sobrava como rolagem dentro do `<main>`).
 */
export function SoAdmin({ children }: { children: ReactNode }) {
  const { role } = useAuth();
  if (role === "admin") return <>{children}</>;
  return (
    <div className="flex justify-center px-6 py-16" data-testid="acesso-restrito">
      <div className="max-w-md space-y-2 text-center">
        <ShieldAlert className="mx-auto h-8 w-8 text-muted-foreground" strokeWidth={1.5} aria-hidden="true" />
        <h1 className="text-2xl font-semibold">Acesso restrito</h1>
        <p className="text-muted-foreground">Só quem administra a conta abre as Configurações. Se precisar mudar algo aqui, fale com um admin.</p>
      </div>
    </div>
  );
}
