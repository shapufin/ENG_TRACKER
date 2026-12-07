import React, { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, Check, BellOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { notificationService, type NotificationRecord } from "../service";
import { formatDistanceToNow } from "date-fns";
import { cn } from "@/lib/utils";
import { useNavigate } from "react-router-dom";
import { isUrgentNotification } from "../urgent";

const NotificationBell: React.FC = () => {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const unreadCountQuery = useQuery({
    queryKey: ["notifications", "unread-count"],
    queryFn: () => notificationService.getUnreadCount(),
    staleTime: 30_000,
    refetchInterval: 60_000,
    meta: { silentError: true },
  });

  const notificationsQuery = useQuery({
    queryKey: ["notifications", "bell"],
    queryFn: () => notificationService.getNotifications(),
    enabled: open,
    staleTime: 30_000,
    meta: { silentError: true },
  });

  const notifications = Array.isArray(notificationsQuery.data)
    ? notificationsQuery.data.slice(0, 5)
    : [];
  const unreadCount = unreadCountQuery.data?.count || 0;

  const handleMarkRead = async (id: number) => {
    try {
      await notificationService.markAsRead(id);
      await queryClient.invalidateQueries({ queryKey: ["notifications"] });
    } catch (err) {
      console.error("Failed to mark notification as read:", err);
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await notificationService.markAllAsRead();
      await queryClient.invalidateQueries({ queryKey: ["notifications"] });
    } catch (err) {
      console.error("Failed to mark all as read:", err);
    }
  };

  const handleNotificationClick = (notification: NotificationRecord) => {
    if (!notification.is_read) {
      void handleMarkRead(notification.id);
    }
    if (notification.link) {
      setOpen(false);
      navigate(notification.link);
    }
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative h-9 w-9 rounded-full"
          aria-label="Notifications"
        >
          <Bell className="h-5 w-5" />
          {unreadCount > 0 && (
            <span className="bg-destructive text-destructive-foreground absolute -top-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full text-[10px] font-medium">
              {unreadCount > 9 ? "9+" : unreadCount}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-80 p-0" align="end">
        <div className="flex items-center justify-between border-b p-4">
          <h4 className="text-sm font-semibold">Notifications</h4>
          {unreadCount > 0 && (
            <Button
              variant="ghost"
              size="control-sm"
              className="px-2 text-xs"
              onClick={handleMarkAllRead}
            >
              Mark all as read
            </Button>
          )}
        </div>
        <div className="max-h-[350px] overflow-y-auto">
          {notifications.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-8 text-center">
              <BellOff className="text-muted-foreground/30 h-8 w-8" />
              <p className="text-muted-foreground mt-2 text-xs">No new notifications</p>
            </div>
          ) : (
            notifications.map((notification) => (
              <div
                key={notification.id}
                onClick={() => handleNotificationClick(notification)}
                className={cn(
                  "hover:bg-muted/50 flex flex-col gap-1 border-b p-4 transition-colors",
                  !notification.is_read && "bg-primary/5",
                  isUrgentNotification(notification) &&
                    "border-l-tone-danger-border bg-tone-danger-surface border-l-4",
                  notification.link && "cursor-pointer"
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-xs leading-none font-medium">
                    {isUrgentNotification(notification) && (
                      <span className="bg-tone-danger-text mr-1.5 rounded px-1 py-0.5 text-xs font-semibold text-white uppercase">
                        Urgent
                      </span>
                    )}
                    {notification.title}
                  </span>
                  <span className="text-muted-foreground shrink-0 text-xs">
                    {formatDistanceToNow(new Date(notification.created_at), { addSuffix: true })}
                  </span>
                </div>
                <p className="text-muted-foreground line-clamp-2 text-xs">{notification.message}</p>
                {!notification.is_read && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="mt-1 h-6 w-fit px-2 text-xs"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleMarkRead(notification.id);
                    }}
                  >
                    <Check className="mr-1 h-3 w-3" /> Mark read
                  </Button>
                )}
              </div>
            ))
          )}
        </div>
        <div className="border-t p-2">
          <Button
            variant="ghost"
            size="sm"
            className="w-full text-xs"
            onClick={() => {
              setOpen(false);
              navigate("/notifications");
            }}
          >
            View all notifications
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
};

export default NotificationBell;
