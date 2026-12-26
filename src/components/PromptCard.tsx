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
  <section className="mb-6 flex flex-col gap-4 rounded-lg border bg-card p-4 sm:flex-row sm:items-center">
    <Icon
      className="hidden h-5 w-5 shrink-0 text-muted-foreground sm:block"
      aria-hidden
    />
    <div className="flex-1">
      <h2 className="text-sm font-medium">{title}</h2>
      <p className="text-sm text-muted-foreground">{description}</p>
    </div>
    <div className="flex gap-2">{children}</div>
  </section>
);

export default PromptCard;
