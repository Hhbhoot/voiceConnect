import { Bell, MessageSquare, Phone } from "lucide-react";
import Logo from "@/components/Logo";

const FEATURES = [
  { icon: Phone, text: "Voice and video calls in your browser" },
  { icon: MessageSquare, text: "Messages, photos and voice notes" },
  { icon: Bell, text: "Rings on all your devices" },
];

interface AuthLayoutProps {
  title: string;
  description: string;
  children: React.ReactNode;
}

// Frame of the sign in and sign up pages
const AuthLayout = ({ title, description, children }: AuthLayoutProps) => (
  <div className="grid min-h-dvh lg:grid-cols-2">
    <div className="dark hidden flex-col justify-between bg-background p-12 text-foreground lg:flex">
      <Logo />
      <div>
        <p className="max-w-md text-4xl font-semibold leading-tight tracking-tight">
          Talk to the people who matter, wherever they are.
        </p>
        <ul className="mt-10 space-y-4">
          {FEATURES.map(({ icon: Icon, text }) => (
            <li
              key={text}
              className="flex items-center gap-3 text-muted-foreground"
            >
              <Icon className="h-5 w-5 shrink-0" aria-hidden />
              {text}
            </li>
          ))}
        </ul>
      </div>
      <p className="text-sm text-muted-foreground">
        Calls are encrypted between you and the other person.
      </p>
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
