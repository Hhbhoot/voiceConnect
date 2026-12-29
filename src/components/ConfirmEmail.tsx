import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import AuthLayout from "@/components/AuthLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useSocket } from "@/contexts/SocketContext";
import { describeError } from "@/lib/errors";
import { authService } from "@/services/auth";

const CODE_LENGTH = 6;
const RESEND_PAUSE = 30 * 1000;

interface ConfirmEmailProps {
  email: string;
  password: string;
  backLabel: string;
  onBack: () => void;
}

// The last step of signing up: enter the code from the email
const ConfirmEmail = ({
  email,
  password,
  backLabel,
  onBack,
}: ConfirmEmailProps) => {
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [isBusy, setIsBusy] = useState(false);
  const [isPausing, setIsPausing] = useState(false); // After a new code
  const inputRef = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();
  const { connectSocket } = useSocket();

  useEffect(() => {
    if (!isPausing) return;
    const timeout = setTimeout(() => setIsPausing(false), RESEND_PAUSE);
    return () => clearTimeout(timeout);
  }, [isPausing]);

  const run = async (action: () => Promise<void>) => {
    setNotice("");
    setIsBusy(true);
    try {
      await action();
      setError(""); // Only now: the page would move under the pointer
    } catch (error) {
      setError(describeError(error));
    } finally {
      setIsBusy(false);
    }
  };

  const confirm = (e: React.FormEvent) => {
    e.preventDefault();
    if (isBusy) return;
    inputRef.current?.focus();
    if (code.length < CODE_LENGTH) {
      setError(`Enter the ${CODE_LENGTH} digits from the email.`);
      return;
    }
    run(async () => {
      const { user } = await authService.confirmEmail(email, password, code);
      connectSocket(user);
      navigate("/dashboard");
    });
  };

  const sendAgain = () => {
    if (isBusy || isPausing) return;
    run(async () => {
      await authService.resendCode(email, password);
      setCode("");
      setIsPausing(true);
      setNotice("We sent a new code. The old one no longer works.");
      inputRef.current?.focus();
    });
  };

  return (
    <AuthLayout
      title="Check your email"
      description={`Enter the ${CODE_LENGTH}-digit code we sent to ${email}.`}
    >
      <form onSubmit={confirm} className="space-y-5" noValidate>
        <div className="space-y-2">
          <Label htmlFor="code">Code</Label>
          <Input
            ref={inputRef}
            id="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            value={code}
            // Also when it is pasted with spaces
            onChange={(e) =>
              setCode(e.target.value.replace(/\D/g, "").slice(0, CODE_LENGTH))
            }
            aria-invalid={!!error}
            aria-describedby={error ? "code-error" : undefined}
            className="h-12 text-center font-mono text-xl tracking-[0.4em]"
            autoFocus
          />
        </div>
        {error && (
          <p id="code-error" role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <p role="status" className="text-sm text-muted-foreground empty:hidden">
          {notice}
        </p>
        <Button type="submit" className="w-full" disabled={isBusy}>
          {isBusy ? "One moment..." : "Confirm"}
        </Button>
      </form>
      <p className="mt-6 text-sm text-muted-foreground">
        Nothing there after a few minutes? Look in your spam folder, or{" "}
        <button
          type="button"
          onClick={sendAgain}
          aria-disabled={isBusy || isPausing}
          className="font-medium text-foreground underline underline-offset-4 aria-disabled:opacity-50"
        >
          send a new code
        </button>
        .
      </p>
      <p className="mt-3 text-sm">
        <button
          type="button"
          onClick={() => !isBusy && onBack()}
          aria-disabled={isBusy}
          className="font-medium text-foreground underline underline-offset-4"
        >
          {backLabel}
        </button>
      </p>
    </AuthLayout>
  );
};

export default ConfirmEmail;
