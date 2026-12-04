import { Navigate, useLocation } from "react-router-dom";
import { useModeloDoCRM } from "@/hooks/useModeloDoCRM";
import { caminhoInicial } from "./areas";

/**
 * A rota "/": a porta de entrada na plataforma. Leva à tela que o modelo da
 * empresa abre primeiro (sem modelo, o Dashboard), com o `state` de quem mandou
 * para cá. Já passou pelo `ProtectedRoute`, mas ele não espera a organização
 * para quem é da equipe: por isso a espera aqui, com o mesmo fundo neutro do
 * guard. A espera tem fim (`carregando` acaba na primeira falha da leitura ou no
 * teto de 4 s): sem o modelo até lá, o destino é o Dashboard, e quem já entrou
 * não volta para cá se ele chegar depois (o menu troca sozinho).
 */
export function Inicio() {
  const location = useLocation();
  const { modelo, carregando } = useModeloDoCRM();
  if (carregando) {
    return <div className="min-h-screen" style={{ background: "var(--via-bg)" }} aria-hidden />;
  }
  return <Navigate to={caminhoInicial(modelo)} replace state={location.state} />;
}
