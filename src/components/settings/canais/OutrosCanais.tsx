import { toast } from "sonner";
import { ExternalLink, RefreshCw } from "lucide-react";
import { Aviso, Botao, BotaoIcone, Cartao, CartaoTopo, Estado } from "@/components/via";
import { channelMeta } from "@/components/whatsapp/ChannelBadge";
import { useWhatsAppSetup } from "@/hooks/useWhatsAppConfig";
import { useConnectZernioChannel, useZernioAccounts } from "@/hooks/useZernioConfig";
import { contaZernioConectada } from "@/lib/conexaoZernio";
import { CANAIS_DO_ZERNIO, s } from "./estilos";

/**
 * Configurações › Canais › Outros canais: as plataformas do Zernio (Instagram,
 * Telegram e outras). Cada plataforma conectada vira uma conta em "Contas conectadas".
 */
export function OutrosCanais() {
  const { data: setup } = useWhatsAppSetup();
  const temZernio = !!setup?.zernio || (setup?.contas ?? []).some((c) => c.provider === "zernio");
  const { data: accounts, isFetching, refetch } = useZernioAccounts(temZernio);
  const connectChannel = useConnectZernioChannel();

  const connected = new Set((accounts ?? []).filter(contaZernioConectada).map((a) => a.platform));

  // A autorização abre em outra aba e nada muda aqui até atualizar: o aviso explica o passo.
  const connect = async (platform: string, label: string) => {
    try {
      const url = await connectChannel.mutateAsync(platform);
      window.open(url, "_blank", "noopener,noreferrer");
      toast.info(`Abrimos a autorização do ${label} em outra aba. Conclua e clique em Atualizar.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : `Não foi possível conectar o ${label}.`);
    }
  };

  return (
    <Cartao ariaLabelledby="outros-canais-titulo" data-testid="canais-outros">
      <CartaoTopo
        id="outros-canais-titulo"
        titulo="Outros canais"
        apoio="Instagram, Telegram, Facebook e outros entram pelo Zernio. Cada canal aparece em Conversas e vira uma conta própria."
        acao={
          temZernio ? (
            <BotaoIcone
              rotulo="Atualizar os canais"
              variante="contorno"
              tamanho="compacto"
              icone={<RefreshCw size={18} strokeWidth={1.5} className={isFetching ? "animate-spin" : undefined} />}
              onClick={() => refetch()}
              disabled={isFetching}
            />
          ) : null
        }
      />
      {!temZernio ? (
        <Aviso tom="info" compacto>
          O Zernio ainda não está conectado. Em Contas conectadas, clique em Adicionar canal e escolha o Zernio.
        </Aviso>
      ) : (
        <ul className={s.lista} aria-label="Outros canais">
          {CANAIS_DO_ZERNIO.map((platform) => {
            const { label, Icon } = channelMeta(platform);
            const ligado = connected.has(platform);
            return (
              <li key={platform} className={s.linha} data-simples="" data-testid={`canal-zernio-${platform}`}>
                <span className={s.icone} aria-hidden="true">
                  <Icon size={18} strokeWidth={1.5} />
                </span>
                <span className={s.textos}>
                  <span className={s.nome}>{label}</span>
                </span>
                <span className={s.acoes}>
                  {ligado ? (
                    <Estado tom="sucesso" rotulo="Conectado" />
                  ) : (
                    <Botao
                      variante="contorno"
                      tamanho="compacto"
                      icone={<ExternalLink size={18} strokeWidth={1.5} />}
                      onClick={() => connect(platform, label)}
                      disabled={connectChannel.isPending}
                      aria-label={`Conectar o ${label}`}
                    >
                      Conectar
                    </Botao>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </Cartao>
  );
}
