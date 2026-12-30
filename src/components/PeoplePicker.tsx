import { useState } from "react";
import SearchInput from "@/components/SearchInput";
import UserAvatar from "@/components/UserAvatar";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import type { User } from "@/services/auth";

interface PeoplePickerProps {
  people?: User[]; // Not loaded yet
  chosen: string[]; // User ids
  onToggle: (id: string) => void;
  limit: number;
}

// A list of contacts to choose from
const PeoplePicker = ({
  people,
  chosen,
  onToggle,
  limit,
}: PeoplePickerProps) => {
  const [query, setQuery] = useState("");
  const text = query.trim().toLowerCase();
  const matches = (people ?? []).filter((person) =>
    person.username.toLowerCase().includes(text),
  );
  const isFull = chosen.length >= limit;

  return (
    <div className="min-w-0 space-y-2">
      <p className="flex justify-between gap-2 text-sm font-medium">
        People
        <span className="font-normal text-muted-foreground" aria-live="polite">
          {isFull
            ? `${chosen.length} chosen, the most`
            : `${chosen.length} chosen`}
        </span>
      </p>
      {/* Enter in the search must not send the form already */}
      <div
        onKeyDown={(event) => {
          if (event.key === "Enter") event.preventDefault();
        }}
      >
        <SearchInput
          label="Search contacts"
          value={query}
          onChange={setQuery}
        />
      </div>
      <ul className="relative h-[min(16rem,32dvh)] overflow-y-auto">
        {!people && (
          <li className="py-8 text-center text-sm text-muted-foreground">
            Loading contacts...
          </li>
        )}
        {people && matches.length === 0 && (
          <li className="py-8 text-center text-sm text-muted-foreground">
            Nobody found.
          </li>
        )}
        {matches.map((person) => {
          const isChosen = chosen.includes(person.id);
          return (
            <li key={person.id}>
              <Label
                htmlFor={`member-${person.id}`}
                className="flex cursor-pointer items-center gap-3 rounded-lg px-2 py-2 text-base hover:bg-accent has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50"
              >
                <UserAvatar user={person} />
                <span className="min-w-0 flex-1 truncate leading-normal">
                  {person.username}
                </span>
                <Checkbox
                  id={`member-${person.id}`}
                  checked={isChosen}
                  disabled={isFull && !isChosen}
                  onCheckedChange={() => onToggle(person.id)}
                  className="h-5 w-5"
                />
              </Label>
            </li>
          );
        })}
      </ul>
    </div>
  );
};

export default PeoplePicker;
