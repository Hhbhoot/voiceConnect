import { Mic, PhoneOff, Video } from "lucide-react";
import Logo from "@/components/Logo";
import UserAvatar from "@/components/UserAvatar";

// A look at the app: a call, and the chat that belongs to it
const Showcase = () => (
  <div aria-hidden className="relative w-full max-w-md">
    <div className="rounded-2xl border border-white/10 bg-white/[0.07] p-6">
      <div className="flex items-center gap-4">
        <UserAvatar user={{ username: "Maya Chen" }} size="lg" />
        <div className="min-w-0 flex-1">
          <p className="font-semibold">Maya Chen</p>
          <p className="text-sm tabular-nums text-brand-muted">
            Video call · 12:48
          </p>
        </div>
        {[Mic, Video].map((Icon, index) => (
          <span
            key={index}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10"
          >
            <Icon className="h-4 w-4" />
          </span>
        ))}
        <span className="flex h-10 w-10 items-center justify-center rounded-full bg-red-600">
          <PhoneOff className="h-4 w-4" />
        </span>
      </div>
    </div>
    <div className="mt-6 space-y-2 text-[0.9375rem] leading-snug">
      <p className="w-fit max-w-[80%] rounded-2xl rounded-bl-md bg-white px-4 py-2.5 text-slate-900">
        Just landed. Can you talk?
      </p>
      <p className="ml-auto w-fit max-w-[80%] rounded-2xl rounded-br-md bg-indigo-500 px-4 py-2.5 text-white">
        Always. Calling you now
      </p>
    </div>
  </div>
);

interface AuthLayoutProps {
  title: string;
  description: string;
  children: React.ReactNode;
}

// Frame of the sign in and sign up pages
const AuthLayout = ({ title, description, children }: AuthLayoutProps) => (
  <div className="grid min-h-dvh lg:grid-cols-2">
    <div className="dark hidden flex-col justify-between gap-12 bg-[radial-gradient(circle_at_20%_0%,hsl(255_60%_38%),hsl(243_50%_20%)_55%,hsl(243_50%_13%))] p-12 text-white lg:flex">
      <Logo />
      <Showcase />
      <div>
        <p className="max-w-md text-3xl font-semibold leading-tight tracking-tight">
          Talk to the people who matter, wherever they are.
        </p>
        <p className="mt-4 text-brand-muted">
          Calls are encrypted between you and the other person.
        </p>
      </div>
    </div>

    <main className="flex flex-col justify-center bg-card px-4 py-10 sm:px-8">
      <div className="mx-auto w-full max-w-sm">
        <Logo className="mb-10 lg:hidden" />
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        <p className="mt-1.5 text-muted-foreground [overflow-wrap:anywhere]">
          {description}
        </p>
        <div className="mt-8">{children}</div>
      </div>
    </main>
  </div>
);

export default AuthLayout;
