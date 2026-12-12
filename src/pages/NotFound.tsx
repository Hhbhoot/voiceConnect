import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";

const NotFound = () => (
  <main className="flex min-h-dvh flex-col items-center justify-center px-6 text-center">
    <h1 className="text-2xl font-semibold tracking-tight">Page not found</h1>
    <p className="mt-2 text-muted-foreground">
      The address may be wrong, or the page has moved.
    </p>
    <Button asChild className="mt-6">
      <Link to="/dashboard">Go to contacts</Link>
    </Button>
  </main>
);

export default NotFound;
