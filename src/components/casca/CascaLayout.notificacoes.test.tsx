import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

// O sino aparece no menu (computador) e no topo (celular). O canal de tempo real das
// notificações é um só: assinado pela casca, nunca pelo sino. Com o sino assinando,
// os dois sinos pedem o mesmo canal e a tela inteira cai.

const realtime = vi.fn();
vi.mock("@/hooks/useNotifications", () => ({
  useNotifications: () => ({ data: [] }),
  useUnreadCount: () => 0,
  useNotificationsRealtime: () => realtime(),
  useMarkNotificationRead: () => ({ mutate: vi.fn() }),
  useMarkAllNotificationsRead: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("./MenuLateral", async () => {
  const { NotificationBell } = await import("@/components/notifications/NotificationBell");
  return { MenuLateral: () => <aside><NotificationBell /></aside> };
});
vi.mock("./Topo", async () => {
  const { NotificationBell } = await import("@/components/notifications/NotificationBell");
  return { Topo: () => <header><NotificationBell /></header> };
});
vi.mock("./Dock", () => ({ Dock: () => null }));
vi.mock("./Chegada", () => ({ Chegada: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock("./tour/TourDaPlataforma", () => ({ TourDaPlataforma: () => null }));

import { NotificationBell } from "@/components/notifications/NotificationBell";
import { CascaLayout } from "./CascaLayout";

beforeEach(() => realtime.mockClear());

describe("o canal das notificações", () => {
  it("o sino não assina o canal, nem aparecendo duas vezes", () => {
    render(
      <MemoryRouter>
        <NotificationBell />
        <NotificationBell />
      </MemoryRouter>,
    );
    expect(realtime).not.toHaveBeenCalled();
  });

  it("a casca assina, com os dois sinos na tela", () => {
    render(
      <MemoryRouter>
        <CascaLayout />
      </MemoryRouter>,
    );
    expect(screen.getAllByRole("button", { name: /notifica/i }).length).toBeGreaterThanOrEqual(2);
    expect(realtime).toHaveBeenCalled();
  });
});
