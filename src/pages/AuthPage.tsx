import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { AuthLayout } from "@/components/auth/AuthLayout";

export default function AuthPage() {
  const { user, isApproved, profileSettled } = useAuth();
  const navigate = useNavigate();
  // Enquanto a pessoa entra ou cria a conta, quem navega é o formulário, no fim da passagem do
  // palco. Sem isto, a sessão nova trocaria a rota no meio da animação.
  const [segurando, setSegurando] = useState(false);

  // Decide o destino só com o perfil resolvido. No instante pós-login o user já
  // existe mas o profile ainda não, e `isApproved` seria false para todo mundo:
  // era isso que fazia o admin ver um flash de "Aguardando Aprovação". Quem
  // navega primeiro nesse fluxo é o LoginForm, que consulta o is_approved real.
  // Quem abre /auth já logado continua indo direto para o destino.
  useEffect(() => {
    if (segurando || !user || !profileSettled) return;
    navigate(isApproved ? "/" : "/pending-approval", { replace: true });
  }, [segurando, user, profileSettled, isApproved, navigate]);

  return <AuthLayout aoSegurar={setSegurando} />;
}
