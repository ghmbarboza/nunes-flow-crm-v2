// Configurações › Canais: a linha de estado diz o que falta em cada jeito de
// conectar e o botão abre o guia no passo certo (pelo endereço `?guia=`).
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import CanaisSettings from "./CanaisSettings";
import type { StatusDoCanal } from "@/lib/channelStatus";

const estado = vi.hoisted(() => ({
  status: { estado: "nao_conectado", label: "Não conectado" } as StatusDoCanal,
  admin: true,
  pediuLogin: [] as boolean[],
}));

vi.mock("@/components/settings/ChannelsSettings", () => ({ default: () => <div data-testid="canais-config" /> }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ isAdmin: estado.admin }) }));
vi.mock("@/hooks/useChannelStatus", () => ({
  useChannelStatus: ({ comLoginDaZernio }: { comLoginDaZernio?: boolean } = {}) => {
    estado.pediuLogin.push(!!comLoginDaZernio);
    return estado.status;
  },
}));

function Endereco() {
  const local = useLocation();
  return <p data-testid="endereco">{`${local.pathname}${local.search}`}</p>;
}

const abrir = () =>
  render(
    <MemoryRouter initialEntries={["/settings/canais"]}>
      <CanaisSettings />
      <Endereco />
    </MemoryRouter>,
  );

beforeEach(() => {
  estado.admin = true;
  estado.pediuLogin = [];
  estado.status = { estado: "nao_conectado", label: "Não conectado" };
});

describe("Canais: a linha de estado", () => {
  it("API oficial esperando o webhook: diz o passo que falta e o botão abre o guia da Meta", () => {
    estado.status = {
      estado: "aguardando_pareamento",
      label: "Falta 1 passo: o webhook na Meta",
      detalhe: "A conta foi verificada, mas a Meta ainda não confirmou o webhook. Até lá, as mensagens não chegam.",
      pendencia: { tipo: "webhook_meta", contaId: "c1" },
    };
    abrir();
    const linha = screen.getByTestId("canais-estado");
    expect(linha).toHaveTextContent("Falta 1 passo: o webhook na Meta");
    expect(linha).toHaveTextContent("a Meta ainda não confirmou o webhook");
    expect(linha).not.toHaveTextContent("Aguardando pareamento");
    fireEvent.click(screen.getByTestId("canais-resolver"));
    expect(screen.getByTestId("endereco")).toHaveTextContent("/settings/canais?guia=meta_official");
  });

  it("o celular que desconectou aparece como erro, com Reconectar pelo QR Code", () => {
    estado.status = {
      estado: "aguardando_pareamento",
      label: "O WhatsApp desconectou",
      detalhe: "O celular saiu da conexão. Leia um QR Code novo para voltar a receber mensagens.",
      pendencia: { tipo: "evolution_caiu", configId: "e1" },
    };
    abrir();
    expect(screen.getByTestId("canais-estado").querySelector("[data-tom]")).toHaveAttribute("data-tom", "erro");
    fireEvent.click(screen.getByRole("button", { name: /Reconectar pelo QR Code/ }));
    expect(screen.getByTestId("endereco")).toHaveTextContent("/settings/canais?guia=evolution&instancia=e1");
  });

  it("conectado: sem botão", () => {
    estado.status = { estado: "conectado", label: "Conectado" };
    abrir();
    expect(screen.getByTestId("canais-estado")).toHaveTextContent("Conectado");
    expect(screen.queryByTestId("canais-resolver")).not.toBeInTheDocument();
  });

  it("quem não é admin vê o estado, sem o botão, e a tela não pergunta à Zernio", () => {
    estado.admin = false;
    estado.status = { estado: "nao_conectado", label: "Falta conectar um canal", detalhe: "…", pendencia: { tipo: "zernio_sem_canal" } };
    abrir();
    expect(screen.getByTestId("canais-estado")).toHaveTextContent("Falta conectar um canal");
    expect(screen.queryByTestId("canais-resolver")).not.toBeInTheDocument();
    expect(estado.pediuLogin.every((v) => v === false)).toBe(true);
  });
});
