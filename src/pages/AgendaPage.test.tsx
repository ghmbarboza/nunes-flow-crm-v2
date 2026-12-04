import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import AgendaPage from "./AgendaPage";

const agora = new Date().toISOString();
function reuniao(id: string, titulo: string, meeting_url: string | null) {
  return {
    id, title: titulo, starts_at: agora, ends_at: agora, status: "scheduled", source: "manual",
    owner_id: null, reminder_sent_at: null, calendar_sync_status: null, calendar_sync_error: null,
    contacts: null, meeting_url,
  };
}

const reunioes = [
  reuniao("r1", "Reunião segura", "https://meet.example/abc"),
  reuniao("r2", "Reunião com golpe", "javascript:alert(document.domain)"),
  reuniao("r3", "Reunião sem link", null),
];

vi.mock("@/components/AppShell", () => ({ AppShell: ({ children }: { children: ReactNode }) => <div>{children}</div> }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "eu" }, profile: { org_id: "org-1" } }) }));
vi.mock("@/hooks/useOrgMembers", () => ({
  useOrgMembers: () => ({ data: [] }),
  useOrgMemberNames: () => new Map(),
}));
vi.mock("@/hooks/useAgenda", async (original) => {
  const real = await original<typeof import("@/hooks/useAgenda")>();
  const mut = { mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false };
  return {
    ...real,
    useAppointments: () => ({ data: reunioes, isLoading: false, error: null }),
    useContactOptions: () => ({ data: [] }),
    useSaveAppointment: () => mut,
    useSetAppointmentStatus: () => mut,
  };
});

describe("AgendaPage: link da reunião", () => {
  it("mostra Entrar só para link http(s)", () => {
    render(
      <MemoryRouter>
        <AgendaPage />
      </MemoryRouter>,
    );
    expect(screen.getByText("Reunião com golpe")).toBeInTheDocument();
    const links = screen.getAllByRole("link", { name: /Entrar/ });
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute("href", "https://meet.example/abc");
    expect(document.querySelector('a[href^="javascript"]')).toBeNull();
  });
});
