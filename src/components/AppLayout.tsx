import {
  LogOut,
  MessageSquare,
  Phone,
  Settings,
  Users,
  type LucideIcon,
} from "lucide-react";
import { Link, Outlet, useLocation } from "react-router-dom";
import ConnectionBanner from "@/components/ConnectionBanner";
import IconButton from "@/components/IconButton";
import { LogoMark } from "@/components/Logo";
import SignOutTrigger from "@/components/SignOutTrigger";
import UserAvatar from "@/components/UserAvatar";
import { useChatNotifications } from "@/contexts/ChatNotificationContext";
import { useContacts } from "@/contexts/ContactContext";
import { cn } from "@/lib/utils";
import { useCurrentUser } from "@/hooks/use-current-user";

interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  paths: string[]; // Pages on which this item is marked as current
}

const NAV_ITEMS: NavItem[] = [
  { to: "/dashboard", label: "Contacts", icon: Users, paths: ["/dashboard"] },
  {
    to: "/messages",
    label: "Messages",
    icon: MessageSquare,
    paths: ["/messages", "/chat", "/group"],
  },
  { to: "/history", label: "Calls", icon: Phone, paths: ["/history"] },
  { to: "/settings", label: "Settings", icon: Settings, paths: ["/settings"] },
];

// What is new on a page, on its icon
const NewsBadge = ({ to }: { to: string }) => {
  const { unreadCount } = useChatNotifications();
  const { incoming } = useContacts();
  const [count, label] =
    to === "/messages"
      ? [unreadCount, "unread messages"]
      : to === "/dashboard"
        ? [incoming.length, "contact requests"]
        : [0, ""];
  if (count === 0) return null;
  return (
    <span className="absolute -right-3.5 -top-2 min-w-5 short:-top-1 rounded-full bg-rose-600 px-1 text-center text-[0.6875rem] font-semibold leading-5 text-white">
      {count > 99 ? "99+" : count}
      <span className="sr-only"> {label}</span>
    </span>
  );
};

// Frame of every page after signing in
const AppLayout = () => {
  const { pathname } = useLocation();
  const user = useCurrentUser();
  const isCurrent = (item: NavItem) => item.paths.includes(pathname);

  return (
    <div className="flex h-dvh flex-col md:flex-row">
      {/* Desktop */}
      <aside className="hidden w-[5.5rem] shrink-0 flex-col items-center bg-brand py-4 short:py-2 text-brand-foreground md:flex">
        <LogoMark />
        <nav
          className="mb-2 mt-6 min-h-0 w-full flex-1 space-y-1 overflow-y-auto px-2 short:mt-2"
          aria-label="Main"
        >
          {NAV_ITEMS.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              aria-current={isCurrent(item) ? "page" : undefined}
              className={cn(
                "flex min-h-16 flex-col items-center justify-center gap-1.5 rounded-lg text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-foreground short:min-h-12 short:gap-0.5",
                isCurrent(item)
                  ? "bg-brand-accent text-brand-foreground"
                  : "text-brand-muted hover:bg-brand-accent/50 hover:text-brand-foreground",
              )}
            >
              <span className="relative">
                <item.icon className="h-5 w-5" aria-hidden />
                <NewsBadge to={item.to} />
              </span>
              {item.label}
            </Link>
          ))}
        </nav>
        <SignOutTrigger>
          <IconButton
            label="Sign out"
            className="shrink-0 text-brand-muted hover:bg-brand-accent hover:text-brand-foreground focus-visible:ring-brand-foreground focus-visible:ring-offset-0"
          >
            <LogOut />
          </IconButton>
        </SignOutTrigger>
        <div className="mt-3 short:mt-1" title={user?.username}>
          <UserAvatar user={user} />
          <span className="sr-only">Signed in as {user?.username}</span>
        </div>
      </aside>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <ConnectionBanner />
        <main className="flex min-h-0 flex-1 flex-col [container-type:inline-size]">
          <Outlet />
        </main>
      </div>

      {/* Phones. Hidden in a chat, where the space is needed for messages. */}
      {pathname !== "/chat" && pathname !== "/group" && (
        <nav
          className="grid shrink-0 grid-cols-4 border-t bg-card pb-[env(safe-area-inset-bottom)] md:hidden"
          aria-label="Main"
        >
          {NAV_ITEMS.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              aria-current={isCurrent(item) ? "page" : undefined}
              className={cn(
                "flex h-16 min-w-0 flex-col items-center justify-center gap-1 text-[length:min(0.75rem,3.8vw)] font-medium leading-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                isCurrent(item) ? "text-foreground" : "text-muted-foreground",
              )}
            >
              <span
                className={cn(
                  "flex h-7 w-14 max-w-full items-center justify-center rounded-full transition-colors",
                  isCurrent(item) && "bg-primary/10 text-highlight",
                )}
              >
                <span className="relative">
                  <item.icon className="h-5 w-5" aria-hidden />
                  <NewsBadge to={item.to} />
                </span>
              </span>
              {item.label}
            </Link>
          ))}
        </nav>
      )}
    </div>
  );
};

export default AppLayout;
