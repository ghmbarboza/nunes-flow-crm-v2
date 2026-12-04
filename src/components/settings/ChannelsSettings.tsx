import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Segmentado } from "@/components/via";
import { ChannelAccountsPanel } from "@/components/settings/ChannelAccountsPanel";
import { Distribuicao } from "@/components/settings/canais/Distribuicao";
import { OutrosCanais } from "@/components/settings/canais/OutrosCanais";
import { s } from "@/components/settings/canais/estilos";

type Parte = "accounts" | "channels" | "distribution";

const PARTES = [
  { valor: "accounts", rotulo: "Contas conectadas", testId: "canais-aba-contas" },
  { valor: "channels", rotulo: "Outros canais", testId: "canais-aba-outros" },
  { valor: "distribution", rotulo: "Distribuição", testId: "canais-aba-distribuicao" },
] as const;

/**
 * Configuração de canais: mora em Configurações > Canais (`CanaisSettings`), item
 * próprio na seção Atendimento. Até 13/11/2026 era o card "Canais de atendimento"
 * de Configurações > Integrações.
 *
 * Até 16/10/2026 a primeira parte era "Provedor ativo", com UM provedor por
 * empresa e um botão "Trocar provedor". Agora é a lista de contas: vários
 * números e vários provedores ao mesmo tempo, cada um com papel e IA próprios.
 *
 * As partes ficam num seletor à vista (`Segmentado`), no lugar das abas. A parte
 * escolhida não vai no endereço: as abas de antes também não iam, e nada abre a
 * tela direto numa delas.
 */
export default function ChannelsSettings() {
  const [parte, setParte] = useState<Parte>("accounts");
  // O guia de conexão (`?guia=`, vindo do topo de Canais, do tour ou do convite do
  // canto) mora em Contas conectadas: abre essa parte para ele aparecer.
  const [busca] = useSearchParams();
  const guia = busca.get("guia");
  useEffect(() => {
    if (guia) setParte("accounts");
  }, [guia]);
  return (
    <div className={s.pilha}>
      <Segmentado<Parte> rotulo="Parte dos canais" opcoes={PARTES} valor={parte} aoMudar={setParte} testId="canais-partes" className={s.seletor} />
      {parte === "accounts" && <ChannelAccountsPanel />}
      {parte === "channels" && <OutrosCanais />}
      {parte === "distribution" && <Distribuicao />}
      <p className={s.nota}>
        O jeito de falar e as regras gerais da IA valem para todos os números e ficam em{" "}
        <Link to="/settings/ia" className={s.link} data-testid="canais-link-ia">
          Configurações › IA
        </Link>
        . As regras de um número ficam no Editar da conta.
      </p>
    </div>
  );
}
