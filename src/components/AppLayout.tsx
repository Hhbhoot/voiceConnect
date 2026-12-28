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
import Logo from "@/components/Logo";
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
    paths: ["/messages", "/chat"],
  },
  { to: "/history", label: "Calls", icon: Phone, paths: ["/history"] },
  { to: "/settings", label: "Settings", icon: Settings, paths: ["/settings"] },
];

// What is new on a page, next to its name
const NewsBadge = ({ to, className }: { to: string; className: string }) => {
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
    <span
      className={cn(
        "min-w-5 rounded-full bg-primary px-1.5 text-center text-xs font-medium leading-5 text-primary-foreground",
        className,
      )}
    >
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
      <aside className="hidden w-60 shrink-0 flex-col border-r bg-card md:flex">
        <Logo className="h-16 px-5" />
        <nav className="flex-1 space-y-1 p-3" aria-label="Main">
          {NAV_ITEMS.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              aria-current={isCurrent(item) ? "page" : undefined}
              className={cn(
                "flex h-10 items-center gap-3 rounded-md px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                isCurrent(item)
                  ? "bg-accent text-foreground"
                  : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
              )}
            >
              <item.icon className="h-[18px] w-[18px]" aria-hidden />
              {item.label}
              <NewsBadge to={item.to} className="ml-auto" />
            </Link>
          ))}
        </nav>
        <div className="flex items-center gap-3 border-t p-3">
          <UserAvatar user={user} size="sm" />
          <span className="min-w-0 flex-1 truncate text-sm font-medium">
            {user?.username}
          </span>
          <SignOutTrigger>
            <IconButton
              label="Sign out"
              className="h-8 w-8 text-muted-foreground"
            >
              <LogOut />
            </IconButton>
          </SignOutTrigger>
        </div>
      </aside>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <ConnectionBanner />
        <main className="flex min-h-0 flex-1 flex-col">
          <Outlet />
        </main>
      </div>

      {/* Phones. Hidden in a chat, where the space is needed for messages. */}
      {pathname !== "/chat" && (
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
                "relative flex h-14 flex-col items-center justify-center gap-1 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                isCurrent(item) ? "text-foreground" : "text-muted-foreground",
              )}
            >
              {isCurrent(item) && (
                <span className="absolute inset-x-6 top-0 h-0.5 rounded-full bg-primary" />
              )}
              <item.icon className="h-5 w-5" aria-hidden />
              {item.label}
              <NewsBadge
                to={item.to}
                className="absolute left-1/2 top-1 ml-1.5"
              />
            </Link>
          ))}
        </nav>
      )}
    </div>
  );
};

export default AppLayout;
