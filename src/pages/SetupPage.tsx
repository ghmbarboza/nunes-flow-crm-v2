import { useEffect, useRef, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { dispensarSetup, retomarSetup } from "@/hooks/useSetupPendente";
import { FluxoSetup, type ControleDoFluxo } from "@/components/setup/FluxoSetup";
import { BarraEtapas } from "@/components/setup/BarraEtapas";
import { faseAnterior, type Fase } from "@/components/setup/fase";
import estilos from "@/components/setup/Setup.module.css";

/**
 * /setup: o onboarding da plataforma, em tela cheia e sem a casca do app. É a
 * primeira coisa que o admin vê depois do cadastro e para onde o guard o leva
 * enquanto o setup não terminou.
 *
 * Em cima, a barra de etapas: a marca, os sete passos (os feitos e o de onde a
 * pessoa parou aceitam clique), "Voltar" (do passo 2 ao 6) e "Continuar depois",
 * que leva ao Dashboard.
 * Não há X: sair é uma escolha dita, que libera o app nesta aba e guarda o
 * progresso (`setup_progress` e as respostas já estão no banco; reabrir cai na
 * parte certa). Membro que chegar aqui por link vai para o app: só admin
 * configura a org.
 */
export default function SetupPage() {
  const { isAdmin } = useAuth();
  const navigate = useNavigate();
  const [fase, setFase] = useState<Fase | null>(null);
  const [recolhida, setRecolhida] = useState(false);
  const [alcancada, setAlcancada] = useState<Fase | null>(null);
  const fluxo = useRef<ControleDoFluxo>(null);

  // Entrar aqui (pelo guard, pelo cadastro ou por Configurações) rearma o
  // guard: "continuar depois" vale até a pessoa voltar ao onboarding.
  useEffect(() => {
    retomarSetup();
  }, []);

  if (!isAdmin) return <Navigate to="/" replace />;

  const depois = () => {
    dispensarSetup();
    // O Dashboard, onde fica o aviso do que falta: a tela inicial do modelo pode ser outra.
    navigate("/dashboard", { replace: true });
  };

  return (
    <div data-identidade="via" className={estilos.pagina} data-testid="setup-page">
      <BarraEtapas
        fase={fase}
        recolhida={recolhida}
        onDepois={depois}
        onVoltar={fase && faseAnterior(fase) ? () => fluxo.current?.voltar() : undefined}
        alcancada={alcancada}
        // No preparo, nenhum passo aceita clique: ele grava a conclusão e não pode desmontar no meio.
        onIrPara={fase && fase !== "preparando" && !recolhida ? (f) => fluxo.current?.irPara(f) : undefined}
      />
      <main className={estilos.palco}>
        <FluxoSetup ref={fluxo} onFase={setFase} onRecolherBarra={setRecolhida} onAlcancada={setAlcancada} />
      </main>
    </div>
  );
}
