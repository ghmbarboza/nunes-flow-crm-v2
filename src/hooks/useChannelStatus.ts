import { useMemo } from "react";
import { statusDoCanal, type StatusDoCanal } from "@/lib/channelStatus";
import { useChannelAccounts } from "@/hooks/useChannelAccounts";
import { useZernioConfig, useZernioPedeLogin } from "@/hooks/useZernioConfig";

/**
 * Status consolidado do canal de atendimento (Canais, checklist, fim do tour),
 * com o que falta em cada jeito de conectar.
 *
 * `comLoginDaZernio` pergunta à Zernio quais contas pedem login de novo
 * (`needsReconnection`). É uma chamada à Zernio: só a tela de Canais liga; o
 * resto do app fica com o estado do banco.
 */
export function useChannelStatus({ comLoginDaZernio = false }: { comLoginDaZernio?: boolean } = {}): StatusDoCanal {
  const { data } = useChannelAccounts();
  const { data: zernio } = useZernioConfig();
  const pedeLogin = useZernioPedeLogin(comLoginDaZernio);
  return useMemo(
    () => statusDoCanal(data, { zernioConfigurada: !!zernio, zernioPedeLogin: pedeLogin }),
    [data, zernio, pedeLogin],
  );
}
