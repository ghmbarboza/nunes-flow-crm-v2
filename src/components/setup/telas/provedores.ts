import type { WhatsAppProvider } from "@/hooks/useWhatsAppConfig";
import type { TomSelo } from "@/components/via";

/** As três formas de ligar o canal que o onboarding oferece. */
export type ProvedorDoCanal = Extract<WhatsAppProvider, "zernio" | "meta_official" | "evolution">;

export interface InfoProvedor {
  id: ProvedorDoCanal;
  titulo: string;
  frase: string;
  dificuldade: { rotulo: string; tom: TomSelo };
  /** "Oficial" (selo neutro) ou o aviso de bloqueio (estado de atenção). */
  oficial: boolean;
  /** Como o canal aparece no sucesso: "Tudo certo, {canal} conectado." */
  canal: string;
}

/** As três formas de conectar, em linguagem de cliente, da mais fácil para a que pede servidor. */
export const PROVEDORES: InfoProvedor[] = [
  {
    id: "zernio",
    titulo: "Vários canais pela Zernio",
    frase: "WhatsApp, Instagram e outros num lugar só. Você só faz o login.",
    dificuldade: { rotulo: "Fácil", tom: "menta" },
    oficial: true,
    canal: "Zernio",
  },
  {
    id: "meta_official",
    titulo: "WhatsApp Business API oficial",
    frase: "Direto na Meta, com a conta Business verificada.",
    dificuldade: { rotulo: "Difícil", tom: "lilas" },
    oficial: true,
    canal: "WhatsApp",
  },
  {
    id: "evolution",
    titulo: "WhatsApp com um número que já tenho",
    frase: "Lê um QR Code com o celular. Precisa de um servidor Evolution.",
    dificuldade: { rotulo: "Médio", tom: "areia" },
    oficial: false,
    canal: "WhatsApp",
  },
];

export interface ComparacaoDoCanal {
  paraQuem: string;
  precisa: string;
  risco: string;
  tempo: string;
}

/**
 * A janela "Qual escolher?": as três formas lado a lado, nas mesmas quatro perguntas. Sem preço,
 * a pedido do Pedro (16/11): o custo muda por plano e por país, e quem decide é o cliente.
 * A Zernio liga o WhatsApp pela API oficial da Meta (login do Facebook); a Evolution lê o QR Code
 * do celular, como o WhatsApp Web, e por isso o número pode ser bloqueado.
 */
export const COMPARACAO: Record<ProvedorDoCanal, ComparacaoDoCanal> = {
  zernio: {
    paraQuem: "Quem quer começar rápido e atender também no Instagram e em outros canais.",
    precisa: "Uma conta na Zernio, com a chave e o perfil do painel dela. Cada canal entra pelo login dele.",
    risco: "Baixo. A Zernio usa a conexão oficial da Meta.",
    tempo: "Alguns minutos.",
  },
  meta_official: {
    paraQuem: "Empresa que manda muitas mensagens e quer a conexão direto com a Meta.",
    precisa: "Uma conta Business verificada na Meta. A configuração é técnica e feita no site da Meta.",
    risco: "Baixo. É a conexão oficial do WhatsApp.",
    tempo: "Rápido com a conta já verificada. Sem ela, a verificação da Meta pode levar alguns dias.",
  },
  evolution: {
    paraQuem: "Quem quer usar o número de WhatsApp que já tem no celular.",
    precisa: "Um servidor Evolution no ar e o celular com o número, para ler o QR Code.",
    risco: "Alto. A conexão não é oficial, e o WhatsApp pode bloquear o número.",
    tempo: "Alguns minutos, se o servidor já estiver no ar.",
  },
};

/** As quatro perguntas da janela, na ordem das linhas. */
export const PERGUNTAS_DA_COMPARACAO: { chave: keyof ComparacaoDoCanal; rotulo: string }[] = [
  { chave: "paraQuem", rotulo: "Para quem é" },
  { chave: "precisa", rotulo: "O que precisa ter" },
  { chave: "risco", rotulo: "Risco" },
  { chave: "tempo", rotulo: "Tempo para ligar" },
];
