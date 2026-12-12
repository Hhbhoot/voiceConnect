import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import AuthLayout from "@/components/AuthLayout";
import PasswordInput from "@/components/PasswordInput";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { describeError } from "@/lib/errors";
import { InvalidLinkError, authService } from "@/services/auth";

const readToken = () =>
  new URLSearchParams(window.location.hash.slice(1)).get("token");

// Opened from the link in the email: /reset-password#token=...
const ResetPassword = () => {
  const [token] = useState(readToken);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [isInvalid, setIsInvalid] = useState(!token);
  const [isLoading, setIsLoading] = useState(false);

  // Keep the token out of the address bar, screenshots and browser history
  useEffect(() => {
    window.history.replaceState(
      window.history.state,
      "",
      window.location.pathname,
    );

    // Opening another link in this tab only changes the part after the #,
    // for which browsers do not load the page again
    const reload = () => window.location.reload();
    window.addEventListener("hashchange", reload);
    return () => window.removeEventListener("hashchange", reload);
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 6) {
      setError("Use at least 6 characters.");
      return;
    }
    if (password !== confirmPassword) {
      setError("The passwords do not match.");
      return;
    }

    setError("");
    setIsLoading(true);
    try {
      await authService.resetPassword(token!, password);
      // A full load, in case someone else was signed in here before
      window.location.assign("/dashboard");
    } catch (error) {
      if (error instanceof InvalidLinkError) setIsInvalid(true);
      else setError(describeError(error));
      setIsLoading(false);
    }
  };

  if (isInvalid) {
    return (
      <AuthLayout
        title="This link no longer works"
        description="It has expired, was already used, or is incomplete. Ask for a new one to continue."
      >
        <Button asChild className="w-full">
          <Link to="/forgot-password">Get a new link</Link>
        </Button>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="Choose a new password"
      description="This also signs you out on your other devices."
    >
      <form onSubmit={handleSubmit} className="space-y-5" noValidate>
        <div className="space-y-2">
          <Label htmlFor="password">New password</Label>
          <PasswordInput
            id="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoFocus
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="confirmPassword">Confirm new password</Label>
          <PasswordInput
            id="confirmPassword"
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
          />
        </div>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <Button type="submit" className="w-full" disabled={isLoading}>
          {isLoading ? "Saving..." : "Save and sign in"}
        </Button>
      </form>
    </AuthLayout>
  );
};

export default ResetPassword;
