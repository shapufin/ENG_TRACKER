import type { ReactElement } from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Link, MemoryRouter, Outlet, Route, Routes, useLocation } from "react-router-dom";

import { MainContentTransition } from "@/components/layout/MainContentTransition";
import { useIsMobile } from "@/hooks/useIsMobile";
import { MFA_STATUS_KEY } from "@/services/mfaKeys";
import { PasskeysSection } from "./PasskeysSection";
import { TwoFactorSection } from "./TwoFactorSection";

vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
);

vi.mock("@/hooks/useIsMobile", () => ({ useIsMobile: vi.fn(() => false) }));
vi.mock("@/services/passkeyService", async () => ({
  ...(await vi.importActual<typeof import("@/services/passkeyService")>(
    "@/services/passkeyService"
  )),
  isPasskeySupported: () => true,
}));

const status = {
  enabled: false,
  enrolled: false,
  required: false,
  required_by: null,
  backup_codes_remaining: 0,
  passkeys: [],
};

const Shell = () => (
  <MainContentTransition pathname={useLocation().pathname}>
    <Outlet />
  </MainContentTransition>
);

const openFromPrompt = (section: ReactElement, state: object, over: object = {}) => {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  // The prompt itself read the status, so Settings has it from its first render.
  client.setQueryData(MFA_STATUS_KEY, { ...status, ...over });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/dashboard"]}>
        <Routes>
          <Route element={<Shell />}>
            <Route
              path="/dashboard"
              element={
                <Link to="/settings" state={state}>
                  Set up
                </Link>
              }
            />
            <Route path="/settings" element={section} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
  fireEvent.click(screen.getByText("Set up"));
};

/** Long enough for the page transition to replace the outgoing copy of the page. */
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 600)));

describe("Settings opened from the logon prompt, through the page transition", () => {
  beforeEach(() => vi.mocked(useIsMobile).mockReturnValue(false));

  it("keeps the add-passkey dialog open", async () => {
    openFromPrompt(<PasskeysSection />, { openPasskeySetup: true });
    await screen.findByText("Add a passkey", { selector: "h2" });
    await settle();
    expect(screen.getByText("Add a passkey", { selector: "h2" })).toBeInTheDocument();
  });

  it("keeps the add-passkey dialog open on a phone with phone approval", async () => {
    vi.mocked(useIsMobile).mockReturnValue(true);
    openFromPrompt(<PasskeysSection />, { openPasskeySetup: true }, { phone_approval: true });
    await screen.findByText("Add a passkey", { selector: "h2" });
    await settle();
    expect(screen.getByText("Add a passkey", { selector: "h2" })).toBeInTheDocument();
  });

  it("keeps the two-factor dialog open", async () => {
    openFromPrompt(<TwoFactorSection />, { openMfaSetup: true });
    await screen.findByText(/turn on two-factor authentication/i, { selector: "h2" });
    await settle();
    expect(
      screen.getByText(/turn on two-factor authentication/i, { selector: "h2" })
    ).toBeInTheDocument();
  });
});
