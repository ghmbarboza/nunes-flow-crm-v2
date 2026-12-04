import { useState, type CSSProperties } from "react";
import { SiMeta, SiWhatsapp } from "react-icons/si";
import type { WhatsAppProvider } from "@/hooks/useWhatsAppConfig";
import estilos from "./Canal.module.css";

/** Nome, descrição e cor de marca de cada forma de conectar, como a pessoa conhece. */
export const PROVEDOR_INFO: Record<WhatsAppProvider, { nome: string; sub: string; cor: string }> = {
  evolution: { nome: "WhatsApp", sub: "com o número que você já tem", cor: "#25D366" },
  meta_official: { nome: "WhatsApp Business", sub: "API oficial da Meta", cor: "#0081FB" },
  zernio: { nome: "Zernio", sub: "WhatsApp, Instagram e outros canais", cor: "#EB3514" },
};

/**
 * A marca do provedor como ícone de app: um quadrado arredondado na cor da
 * marca, do tamanho que o lugar pedir (a apresentação em tela cheia, a face da
 * moeda na fusão).
 *
 * WhatsApp usa o glifo da biblioteca de marcas (react-icons/si) sobre o verde
 * oficial. Meta e Zernio usam as logos oficiais que estão em public/logos
 * (meta.png com fundo transparente; zernio.png é o próprio ícone do app) e,
 * se o arquivo faltar, caem no glifo da Meta e na inicial do Zernio.
 */
export function LogoDoProvedor({ provedor, tamanho = 96, className = "" }: { provedor: WhatsAppProvider; tamanho?: number; className?: string }) {
  const [semArquivo, setSemArquivo] = useState(false);
  const info = PROVEDOR_INFO[provedor];
  const caixa: CSSProperties = { width: tamanho, height: tamanho, background: info.cor, color: "#fff" };

  if (provedor === "evolution") {
    return (
      <span className={`via-logo-tile ${className}`} style={caixa} aria-hidden>
        <SiWhatsapp size={Math.round(tamanho * 0.64)} />
      </span>
    );
  }

  if (provedor === "meta_official") {
    return (
      <span className={`via-logo-tile ${className}`} style={{ ...caixa, background: "#fff", color: info.cor }} aria-hidden>
        {semArquivo ? (
          <SiMeta size={Math.round(tamanho * 0.6)} />
        ) : (
          <img src="/logos/meta.png" alt="" width={tamanho} height={tamanho} style={{ width: tamanho * 0.84, height: tamanho * 0.84 }} onError={() => setSemArquivo(true)} />
        )}
      </span>
    );
  }

  return (
    <span className={`via-logo-tile ${className}`} style={caixa} aria-hidden>
      {semArquivo ? (
        <span style={{ fontSize: Math.round(tamanho * 0.5), fontWeight: 600, lineHeight: 1 }}>Z</span>
      ) : (
        <img src="/logos/zernio.png" alt="" width={tamanho} height={tamanho} style={{ width: tamanho, height: tamanho }} onError={() => setSemArquivo(true)} />
      )}
    </span>
  );
}

/**
 * O logo de terceiro num ladrilho neutro (64×44, raio de item): nunca o maior
 * destaque da tela. O nome do provedor está escrito ao lado, então é decoração.
 */
export function LogoNoLadrilho({ provedor }: { provedor: WhatsAppProvider }) {
  const [semArquivo, setSemArquivo] = useState(false);
  let miolo;
  if (provedor === "evolution") {
    miolo = <SiWhatsapp size={24} color="var(--via-whatsapp)" />;
  } else if (provedor === "meta_official") {
    miolo = semArquivo ? (
      <SiMeta size={24} color={PROVEDOR_INFO.meta_official.cor} />
    ) : (
      <img src="/logos/meta.png" alt="" width={30} height={30} style={{ width: 30, height: 30, objectFit: "contain" }} onError={() => setSemArquivo(true)} />
    );
  } else {
    miolo = <LogoDoProvedor provedor="zernio" tamanho={26} />;
  }
  return (
    <span className={estilos.ladrilho} aria-hidden="true">
      {miolo}
    </span>
  );
}

/** O glifo do WhatsApp, no selo "Canal" do cabeçalho. */
export function GlifoWhatsApp() {
  return <SiWhatsapp aria-hidden="true" />;
}
