import { Search } from "lucide-react";
import { Input } from "@/components/ui/input";

interface SearchInputProps {
  label: string;
  value: string;
  maxLength?: number;
  onChange: (value: string) => void;
}

const SearchInput = ({
  label,
  value,
  maxLength,
  onChange,
}: SearchInputProps) => (
  <div className="relative">
    <Search
      className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
      aria-hidden
    />
    <Input
      type="search"
      aria-label={label}
      placeholder={label}
      value={value}
      maxLength={maxLength}
      onChange={(e) => onChange(e.target.value)}
      className="border-transparent bg-muted pl-9"
    />
  </div>
);

export default SearchInput;
