import { BellOff } from "lucide-react";

// After the name of a muted person or group
const MutedIcon = () => (
  <span className="shrink-0 text-muted-foreground" title="Muted">
    <BellOff className="h-3.5 w-3.5" aria-hidden />
    <span className="sr-only">Muted</span>
  </span>
);

export default MutedIcon;
