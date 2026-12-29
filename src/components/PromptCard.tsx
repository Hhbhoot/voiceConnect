import type { LucideIcon } from "lucide-react";

interface PromptCardProps {
  icon: LucideIcon;
  title: string;
  description: React.ReactNode;
  children: React.ReactNode; // Buttons
}

// Suggests something at the top of a page
const PromptCard = ({
  icon: Icon,
  title,
  description,
  children,
}: PromptCardProps) => (
  <section className="mb-6 flex flex-col gap-4 rounded-lg border border-primary/20 bg-primary/5 p-4 sm:flex-row sm:items-center">
    <span className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-md bg-primary/10 text-highlight sm:flex">
      <Icon className="h-5 w-5" aria-hidden />
    </span>
    <div className="flex-1">
      <h2 className="text-sm font-semibold">{title}</h2>
      <p className="text-sm text-muted-foreground">{description}</p>
    </div>
    <div className="flex gap-2">{children}</div>
  </section>
);

export default PromptCard;
