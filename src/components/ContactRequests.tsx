import { useEffect, useRef } from "react";
import { Check, RotateCw, X } from "lucide-react";
import { PersonMenu, usePersonDialogs } from "@/components/PersonMenu";
import UserAvatar from "@/components/UserAvatar";
import { Button } from "@/components/ui/button";
import { useContacts } from "@/contexts/ContactContext";
import { cardGrid } from "@/lib/card-grid";
import { cn } from "@/lib/utils";
import type { Person } from "@/services/contacts";

interface SectionProps {
  title: string;
  people: Person[];
  children: (person: Person) => React.ReactNode; // Actions
}

const Section = ({ title, people, children }: SectionProps) =>
  people.length > 0 && (
    <section className="mt-6">
      <h2 className="mb-2 px-1 text-sm font-semibold text-muted-foreground">
        {title}
      </h2>
      <ul className={cardGrid.list}>
        {people.map((person) => (
          <li
            key={person.id}
            className={cn(
              "flex items-center gap-3 py-2.5 pl-3 pr-1 sm:pr-2",
              cardGrid.item,
              "lg:py-4",
            )}
          >
            <UserAvatar user={person} />
            <span className="min-w-0 flex-1 truncate font-medium">
              {person.username}
            </span>
            {children(person)}
          </li>
        ))}
      </ul>
    </section>
  );

// Contact requests that wait for an answer
const ContactRequests = () => {
  const {
    incoming,
    outgoing,
    hasFailed,
    reload,
    isSaving,
    accept,
    decline,
    withdraw,
  } = useContacts();
  const containerRef = useRef<HTMLDivElement>(null);
  const pressedRef = useRef<HTMLElement | null>(null);
  const { open, dialogs } = usePersonDialogs({
    onClosed: (button) => {
      // If the person was blocked, their request disappears a moment later
      pressedRef.current = button;
      (button.isConnected ? button : containerRef.current)?.focus();
    },
  });

  // The button that was pressed is gone, or was disabled if it failed. Continue
  // from there instead of the top of the page, unless the user has moved on.
  useEffect(() => {
    const pressed = pressedRef.current;
    if (isSaving || !pressed) return;
    if (document.activeElement === pressed) return;
    pressedRef.current = null;
    if (document.activeElement !== document.body) return;
    (pressed.isConnected ? pressed : containerRef.current)?.focus();
  }, [isSaving, incoming]);

  const run =
    (action: (person: Person) => unknown, person: Person) =>
    (event: React.MouseEvent<HTMLButtonElement>) => {
      pressedRef.current = event.currentTarget;
      action(person);
    };

  return (
    <div
      ref={containerRef}
      tabIndex={-1}
      role="group"
      aria-label="Contact requests"
      className="focus:outline-none"
    >
      {hasFailed && (
        <div className="mt-6 flex items-center justify-between gap-4 rounded-lg border bg-card p-4">
          <p role="status" className="text-sm text-muted-foreground">
            Contact requests could not be loaded.
          </p>
          <Button
            variant="outline"
            size="sm"
            className="shrink-0"
            onClick={reload}
          >
            <RotateCw />
            Try again
          </Button>
        </div>
      )}
      <Section title="Contact requests" people={incoming}>
        {(person) => (
          <div className="flex shrink-0 items-center gap-1">
            <Button
              size="sm"
              aria-label={`Accept ${person.username}`}
              disabled={isSaving}
              onClick={run(accept, person)}
            >
              <Check />
              <span className="hidden sm:inline">Accept</span>
            </Button>
            <Button
              size="sm"
              variant="outline"
              aria-label={`Decline ${person.username}`}
              disabled={isSaving}
              onClick={run(decline, person)}
            >
              <X />
              <span className="hidden sm:inline">Decline</span>
            </Button>
            <PersonMenu person={person} onChoose={open} />
          </div>
        )}
      </Section>
      <Section title="Waiting for an answer" people={outgoing}>
        {(person) => (
          <Button
            size="sm"
            variant="outline"
            aria-label={`Cancel request to ${person.username}`}
            disabled={isSaving}
            onClick={run(withdraw, person)}
          >
            Cancel
          </Button>
        )}
      </Section>
      {dialogs}
    </div>
  );
};

export default ContactRequests;
