import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Conversation } from "@/hooks/useConversations";

/**
 * O MessagePanel sozinho com o rascunho do Seu dia: o contrato da prop
 * (uma vez por id, e a resposta de usou ou não). O caminho inteiro, com o
 * state da navegação, está em Inbox.test.tsx. Os hooks do banco são falsos.
 */
const fio = vi.hoisted(() => ({ mensagens: [] as unknown[] }));
const mut = vi.hoisted(() => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false }));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "u1" }, isAdmin: true, profile: { crm_role: null } }) }));
vi.mock("@/hooks/useConversations", async (original) => ({
  ...(await original<typeof import("@/hooks/useConversations")>()),
  useMessages: () => ({ data: fio.mensagens, isLoading: false, isFetching: false }),
  useSendMessage: () => mut,
  useUpdateConversation: () => mut,
  useMarkRead: () => mut,
}));
vi.mock("@/hooks/useScheduledMessages", () => ({
  useScheduledMessages: () => ({ data: [] }),
  useCancelScheduledMessage: () => mut,
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/components/whatsapp/LinkContactDialog", () => ({ LinkContactDialog: () => null }));
vi.mock("@/components/whatsapp/ReportAIResponseDialog", () => ({ ReportAIResponseDialog: () => null }));
vi.mock("@/components/whatsapp/TransferDialog", () => ({ TransferDialog: () => null }));
vi.mock("@/components/whatsapp/SendTemplateDialog", () => ({ SendTemplateDialog: () => null }));
vi.mock("@/components/whatsapp/QuickReplyPicker", () => ({ QuickReplyPicker: () => null }));
vi.mock("@/components/contacts/ScheduleMessageDialog", () => ({ ScheduleMessageDialog: () => null }));

import { MessagePanel } from "./MessagePanel";

const CONVERSA = "1b2c3d4e-5f60-4a7b-8c9d-0e1f2a3b4c5d";
const conversa = {
  id: CONVERSA, channel: "whatsapp", status: "human_takeover", provider: "evolution", unread_count: 0,
  last_message_at: "2026-11-19T10:00:00Z", contact: { id: "ct1", first_name: "Ana", last_name: null, avatar_url: null },
  phone_number: "5511999990000", tags: [],
} as unknown as Conversation;
const mensagem = (id: string) => ({
  id, conversation_id: CONVERSA, direction: "inbound", type: "text", content: `mensagem ${id}`, is_from_ai: false,
  is_internal_note: false, scheduled_message_id: null, sent_at: "2026-11-19T10:00:00Z", created_at: "2026-11-19T10:00:00Z",
});

const painel = (props: Partial<Parameters<typeof MessagePanel>[0]> = {}) => (
  <MessagePanel conversation={conversa} provider="evolution" {...props} />
);
const campo = () => document.querySelector<HTMLTextAreaElement>('[data-testid="inbox-caixa"] textarea');

beforeEach(() => {
  fio.mensagens = [mensagem("m1")];
  Element.prototype.scrollIntoView = vi.fn();
  mut.mutate.mockReset();
  mut.mutateAsync.mockReset();
});

describe("MessagePanel com o rascunho do Seu dia", () => {
  it("preenche uma vez por id: re-desenhar com o mesmo rascunho não apaga o que a pessoa mexeu", () => {
    const { rerender } = render(painel({ rascunho: { id: "k1", texto: "Primeiro" } }));
    expect(campo()?.value).toBe("Primeiro");
    fireEvent.change(campo()!, { target: { value: "Mexido à mão" } });
    // O mesmo rascunho de novo, com uma mensagem nova chegando: fica o que a pessoa mexeu.
    fio.mensagens = [mensagem("m1"), mensagem("m2")];
    rerender(painel({ rascunho: { id: "k1", texto: "Primeiro" } }));
    expect(campo()?.value).toBe("Mexido à mão");
  });

  it("diz a quem deu o rascunho que ele foi para o campo, uma vez", () => {
    const aoUsar = vi.fn();
    const { rerender } = render(painel({ rascunho: { id: "k1", texto: "Oi, Ana." }, aoUsarRascunho: aoUsar }));
    rerender(painel({ rascunho: { id: "k1", texto: "Oi, Ana." }, aoUsarRascunho: aoUsar }));
    expect(aoUsar).toHaveBeenCalledTimes(1);
    expect(aoUsar).toHaveBeenCalledWith("k1", "entrou");
  });

  it("com texto da pessoa no campo, o rascunho não troca o que ela escreveu, e diz que o campo tinha texto", () => {
    const aoUsar = vi.fn();
    const { rerender } = render(painel({ aoUsarRascunho: aoUsar }));
    fireEvent.change(campo()!, { target: { value: "Oi Ana, já te respondo" } });
    rerender(painel({ rascunho: { id: "k1", texto: "Oi, Ana! Posso te mandar a proposta hoje?" }, aoUsarRascunho: aoUsar }));
    expect(campo()?.value).toBe("Oi Ana, já te respondo");
    expect(aoUsar).toHaveBeenCalledTimes(1);
    expect(aoUsar).toHaveBeenCalledWith("k1", "campo_com_texto");
    expect(mut.mutateAsync).not.toHaveBeenCalled();
  });

  it("também a nota interna que a pessoa escrevia fica, e o campo segue na nota", () => {
    const aoUsar = vi.fn();
    const { rerender } = render(painel({ aoUsarRascunho: aoUsar }));
    const nota = () => screen.getByRole("button", { name: "Nota interna" });
    fireEvent.click(nota());
    expect(nota()).toHaveAttribute("aria-pressed", "true");
    expect(campo()).toHaveAttribute("placeholder", "Escreva uma nota interna");
    fireEvent.change(campo()!, { target: { value: "Cliente pediu desconto" } });
    rerender(painel({ rascunho: { id: "k1", texto: "Oi, Ana." }, aoUsarRascunho: aoUsar }));
    expect(campo()?.value).toBe("Cliente pediu desconto");
    // Segue na nota: o botão ligado, o campo da nota e o Anotar.
    expect(nota()).toHaveAttribute("aria-pressed", "true");
    expect(campo()).toHaveAccessibleName("Nota interna");
    expect(campo()).toHaveAttribute("placeholder", "Escreva uma nota interna");
    expect(screen.getByRole("button", { name: "Anotar" })).toBeInTheDocument();
    expect(aoUsar).toHaveBeenCalledWith("k1", "campo_com_texto");
  });

  it("só espaço em branco não é texto: o rascunho entra", () => {
    const aoUsar = vi.fn();
    const { rerender } = render(painel({ aoUsarRascunho: aoUsar }));
    fireEvent.change(campo()!, { target: { value: "  \n " } });
    rerender(painel({ rascunho: { id: "k1", texto: "Oi, Ana." }, aoUsarRascunho: aoUsar }));
    expect(campo()?.value).toBe("Oi, Ana.");
    expect(aoUsar).toHaveBeenCalledWith("k1", "entrou");
  });

  it("um rascunho intocado não é texto da pessoa: o seguinte entra no lugar dele; o mexido fica", () => {
    const aoUsar = vi.fn();
    const { rerender } = render(painel({ rascunho: { id: "k1", texto: "Primeiro" }, aoUsarRascunho: aoUsar }));
    rerender(painel({ rascunho: { id: "k2", texto: "Segundo" }, aoUsarRascunho: aoUsar }));
    expect(campo()?.value).toBe("Segundo");
    expect(aoUsar).toHaveBeenLastCalledWith("k2", "entrou");
    fireEvent.change(campo()!, { target: { value: "Segundo, com um ajuste" } });
    rerender(painel({ rascunho: { id: "k3", texto: "Terceiro" }, aoUsarRascunho: aoUsar }));
    expect(campo()?.value).toBe("Segundo, com um ajuste");
    expect(aoUsar).toHaveBeenLastCalledWith("k3", "campo_com_texto");
  });

  it("sem campo, diz que não usou e não põe nada no estado do campo", () => {
    const aoUsar = vi.fn();
    const { rerender } = render(painel({
      conversation: { ...conversa, status: "closed" }, rascunho: { id: "k1", texto: "Oi, Ana." }, aoUsarRascunho: aoUsar,
    }));
    expect(campo()).toBeNull();
    expect(aoUsar).toHaveBeenCalledTimes(1);
    expect(aoUsar).toHaveBeenCalledWith("k1", "sem_campo");
    // Reaberta, o campo vem vazio: o rascunho não ficou escondido no estado.
    rerender(painel({ conversation: conversa, rascunho: { id: "k1", texto: "Oi, Ana." }, aoUsarRascunho: aoUsar }));
    expect(campo()?.value).toBe("");
  });

  it("sem rascunho, o campo abre vazio, como sempre", () => {
    render(painel());
    expect(campo()?.value).toBe("");
  });
});
