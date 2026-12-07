import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import NotificationBell from "./NotificationBell";
import { notificationService } from "../service";
import type { NotificationRecord } from "../service";

const mockNavigate = vi.fn();
vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual("react-router-dom");
  return { ...actual, useNavigate: () => mockNavigate };
});

vi.mock("../service", () => ({
  notificationService: {
    getNotifications: vi.fn(),
    getUnreadCount: vi.fn(),
    markAsRead: vi.fn(),
    markAllAsRead: vi.fn(),
  },
}));

const baseNotification: NotificationRecord = {
  id: 1,
  title: "Test",
  message: "Test message",
  is_read: false,
  created_at: new Date().toISOString(),
  link: "/dashboard",
} as NotificationRecord;

const renderBell = (ui: React.ReactNode = <NotificationBell />) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>
  );
};

describe("NotificationBell", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders empty state", async () => {
    vi.mocked(notificationService.getNotifications).mockResolvedValue([]);
    vi.mocked(notificationService.getUnreadCount).mockResolvedValue({ count: 0 });
    renderBell();
    fireEvent.click(screen.getByRole("button"));
    await waitFor(() => expect(screen.getByText("No new notifications")).toBeInTheDocument());
  });

  it("shows unread badge and notification list", async () => {
    vi.mocked(notificationService.getNotifications).mockResolvedValue([baseNotification]);
    vi.mocked(notificationService.getUnreadCount).mockResolvedValue({ count: 5 });
    renderBell();
    await waitFor(() => expect(screen.getByText("5")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button"));
    await waitFor(() => expect(screen.getByText("Test")).toBeInTheDocument());
  });

  it("shows the urgent badge for a month-closure reminder only", async () => {
    vi.mocked(notificationService.getNotifications).mockResolvedValue([
      {
        ...baseNotification,
        id: 7,
        title: "Urgent: finalize",
        dedupe_key: "tl-urgent-close:2026-10:user:5",
      },
      { ...baseNotification, id: 8, title: "Ordinary", dedupe_key: "period-close:1:user:5" },
    ]);
    vi.mocked(notificationService.getUnreadCount).mockResolvedValue({ count: 2 });
    renderBell();
    fireEvent.click(screen.getByRole("button"));
    await waitFor(() => expect(screen.getByText("Ordinary")).toBeInTheDocument());
    expect(screen.getAllByText("Urgent")).toHaveLength(1);
  });

  it("marks a notification as read", async () => {
    vi.mocked(notificationService.getNotifications).mockResolvedValue([baseNotification]);
    vi.mocked(notificationService.getUnreadCount).mockResolvedValue({ count: 1 });
    vi.mocked(notificationService.markAsRead).mockResolvedValue(undefined);
    renderBell();
    fireEvent.click(screen.getByRole("button"));
    await waitFor(() => expect(screen.getByText("Mark read")).toBeInTheDocument());
    await act(async () => {
      fireEvent.click(screen.getByText("Mark read"));
    });
    expect(notificationService.markAsRead).toHaveBeenCalledWith(1);
  });

  it("marks all as read", async () => {
    vi.mocked(notificationService.getNotifications).mockResolvedValue([baseNotification]);
    vi.mocked(notificationService.getUnreadCount).mockResolvedValue({ count: 1 });
    vi.mocked(notificationService.markAllAsRead).mockResolvedValue(undefined);
    renderBell();
    fireEvent.click(screen.getByRole("button"));
    await waitFor(() => expect(screen.getByText("Mark all as read")).toBeInTheDocument());
    await act(async () => {
      fireEvent.click(screen.getByText("Mark all as read"));
    });
    expect(notificationService.markAllAsRead).toHaveBeenCalled();
  });

  it("navigates and marks as read when clicking an unread notification with link", async () => {
    vi.mocked(notificationService.getNotifications).mockResolvedValue([baseNotification]);
    vi.mocked(notificationService.getUnreadCount).mockResolvedValue({ count: 1 });
    vi.mocked(notificationService.markAsRead).mockResolvedValue(undefined);
    renderBell();
    fireEvent.click(screen.getByRole("button"));
    await waitFor(() => expect(screen.getByText("Test")).toBeInTheDocument());
    await act(async () => {
      fireEvent.click(screen.getByText("Test"));
    });
    expect(notificationService.markAsRead).toHaveBeenCalledWith(1);
    expect(mockNavigate).toHaveBeenCalledWith("/dashboard");
  });

  it("does not re-mark an already-read notification when clicked", async () => {
    vi.mocked(notificationService.getNotifications).mockResolvedValue([
      { ...baseNotification, is_read: true },
    ]);
    vi.mocked(notificationService.getUnreadCount).mockResolvedValue({ count: 0 });
    renderBell();
    fireEvent.click(screen.getByRole("button"));
    await waitFor(() => expect(screen.getByText("Test")).toBeInTheDocument());
    fireEvent.click(screen.getByText("Test"));
    expect(notificationService.markAsRead).not.toHaveBeenCalled();
    expect(mockNavigate).toHaveBeenCalledWith("/dashboard");
  });

  it("navigates to all notifications", async () => {
    vi.mocked(notificationService.getNotifications).mockResolvedValue([]);
    vi.mocked(notificationService.getUnreadCount).mockResolvedValue({ count: 0 });
    renderBell();
    fireEvent.click(screen.getByRole("button"));
    await waitFor(() => expect(screen.getByText("View all notifications")).toBeInTheDocument());
    fireEvent.click(screen.getByText("View all notifications"));
    expect(mockNavigate).toHaveBeenCalledWith("/notifications");
  });

  it("handles non-array data from service", async () => {
    vi.mocked(notificationService.getNotifications).mockResolvedValue(undefined as any);
    vi.mocked(notificationService.getUnreadCount).mockResolvedValue({ count: 0 });
    renderBell();
    fireEvent.click(screen.getByRole("button"));
    await waitFor(() => expect(screen.getByText("No new notifications")).toBeInTheDocument());
  });

  it("gives the icon-only bell trigger an accessible name", async () => {
    // Audit 2026-09-07: the bell renders on every page as an unnamed
    // icon-only button — screen readers announced it as bare "button".
    vi.mocked(notificationService.getNotifications).mockResolvedValue([]);
    vi.mocked(notificationService.getUnreadCount).mockResolvedValue({ count: 0 });
    renderBell();
    await waitFor(() => expect(notificationService.getUnreadCount).toHaveBeenCalled());
    expect(screen.getByRole("button", { name: /notifications/i })).toBeInTheDocument();
  });

  it("deduplicates unread count across mobile+desktop slots and defers list fetch until opened", async () => {
    vi.mocked(notificationService.getNotifications).mockResolvedValue([baseNotification]);
    vi.mocked(notificationService.getUnreadCount).mockResolvedValue({ count: 3 });
    renderBell(
      <>
        <NotificationBell />
        <NotificationBell />
      </>
    );

    await waitFor(() => expect(screen.getAllByText("3")).toHaveLength(2));
    expect(notificationService.getUnreadCount).toHaveBeenCalledTimes(1);
    expect(notificationService.getNotifications).not.toHaveBeenCalled();

    fireEvent.click(screen.getAllByRole("button", { name: /notifications/i })[0]);
    await waitFor(() => expect(notificationService.getNotifications).toHaveBeenCalledTimes(1));
  });
});
