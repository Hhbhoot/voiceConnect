import { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import AuthLayout from "@/components/AuthLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { describeError } from "@/lib/errors";
import { authService } from "@/services/auth";

const BackToSignIn = () => (
  <p className="mt-6 text-sm">
    <Link
      to="/"
      className="font-medium text-foreground underline underline-offset-4"
    >
      Back to sign in
    </Link>
  </p>
);

const ForgotPassword = () => {
  // Filled in already on the sign in page
  const [email, setEmail] = useState<string>(useLocation().state?.email ?? "");
  const [error, setError] = useState("");
  const [status, setStatus] = useState<"idle" | "sending" | "sent">("idle");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setStatus("sending");
    try {
      await authService.requestPasswordReset(email.trim());
      setStatus("sent");
    } catch (error) {
      setError(describeError(error));
      setStatus("idle");
    }
  };

  if (status === "sent") {
    return (
      <AuthLayout
        title="Check your email"
        description={`If ${email.trim()} has an account, we sent it a link to choose a new password.`}
      >
        <p className="text-sm text-muted-foreground" role="status">
          The link works for 1 hour. Nothing there after a few minutes? Look in
          your spam folder, or{" "}
          <button
            type="button"
            onClick={() => setStatus("idle")}
            className="font-medium text-foreground underline underline-offset-4"
          >
            try again
          </button>
          .
        </p>
        <BackToSignIn />
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="Forgot your password?"
      description="Enter your email and we'll send you a link to choose a new one."
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        <div className="space-y-2">
          <Label htmlFor="email">Email</Label>
          <Input
            id="email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            autoFocus
          />
        </div>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <Button
          type="submit"
          className="w-full"
          disabled={status === "sending"}
        >
          {status === "sending" ? "Sending..." : "Send link"}
        </Button>
      </form>
      <BackToSignIn />
    </AuthLayout>
  );
};

export default ForgotPassword;
