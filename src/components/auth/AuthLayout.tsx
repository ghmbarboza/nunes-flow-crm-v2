import { useEffect, useRef, useState } from "react";

import { usePrimeiroAcesso } from "@/hooks/usePrimeiroAcesso";

import { LoginForm } from "./LoginForm";
import { PalcoConta } from "./PalcoConta";
import { SignupForm } from "./SignupForm";

type Tela = "entrar" | "criar";

interface Props {
  /** Liga enquanto a pessoa entra ou cria a conta (o /auth segura o redirecionamento). */
  aoSegurar?: (segurando: boolean) => void;
}

/**
 * Tela de /auth: o palco "Presença" com Entrar e Criar conta no mesmo cartão.
 *
 * Instância nova (nenhum cadastro ainda): abre direto em Criar conta, com o título "Crie a conta
 * de administrador", porque o primeiro cadastro é quem vira administrador da plataforma. Depois
 * disso, a tela é a de sempre: Entrar, com o Criar conta no rodapé.
 */
export function AuthLayout({ aoSegurar }: Props) {
  const { primeiroAcesso, carregando } = usePrimeiroAcesso();
  const [tela, setTela] = useState<Tela>(() => (primeiroAcesso ? "criar" : "entrar"));
  const escolheu = useRef(false);

  // A resposta do primeiro acesso chega depois da primeira pintura: só empurra para o cadastro
  // se a pessoa ainda não trocou de tela por conta própria.
  useEffect(() => {
    if (primeiroAcesso && !escolheu.current) setTela("criar");
  }, [primeiroAcesso]);

  const trocar = (nova: Tela) => {
    escolheu.current = true;
    setTela(nova);
  };

  const testId = carregando ? "auth-carregando" : primeiroAcesso ? "auth-primeiro-acesso" : "auth-login";

  return (
    <PalcoConta tela={tela}>
      <div data-testid={testId} data-tela={tela}>
        {tela === "entrar" ? (
          <LoginForm aoCriarConta={() => trocar("criar")} aoSegurar={aoSegurar} />
        ) : (
          <SignupForm primeiroAcesso={primeiroAcesso} aoEntrar={() => trocar("entrar")} aoSegurar={aoSegurar} />
        )}
      </div>
    </PalcoConta>
  );
}
