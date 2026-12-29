import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import AuthLayout from "@/components/AuthLayout";
import ConfirmEmail from "@/components/ConfirmEmail";
import PasswordInput from "@/components/PasswordInput";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useSocket } from "@/contexts/SocketContext";
import { describeError } from "@/lib/errors";
import { EmailNotConfirmedError, authService } from "@/services/auth";

const EMPTY_FORM = {
  username: "",
  email: "",
  password: "",
  confirmPassword: "",
  gender: "",
};
type Form = typeof EMPTY_FORM;
type Errors = Partial<Record<keyof Form | "form", string>>;

const validate = (form: Form): Errors => {
  const errors: Errors = {};
  const username = form.username.trim();
  if (username.length < 3) errors.username = "Use at least 3 characters.";
  else if (username.length > 30) errors.username = "Use at most 30 characters.";
  if (!/^\S+@\S+\.\S+$/.test(form.email.trim())) {
    errors.email = "Enter a valid email address.";
  }
  if (form.password.length < 6) errors.password = "Use at least 6 characters.";
  if (form.confirmPassword !== form.password) {
    errors.confirmPassword = "The passwords do not match.";
  }
  if (!form.gender) errors.gender = "Choose an option.";
  return errors;
};

interface FieldProps {
  id: keyof Form;
  label: string;
  error?: string;
  children: React.ReactNode;
}

const Field = ({ id, label, error, children }: FieldProps) => (
  <div className="space-y-2">
    <Label htmlFor={id}>{label}</Label>
    {children}
    {error && (
      <p id={`${id}-error`} className="text-sm text-destructive">
        {error}
      </p>
    )}
  </div>
);

const Register = () => {
  const [form, setForm] = useState(EMPTY_FORM);
  const [errors, setErrors] = useState<Errors>({});
  const [isLoading, setIsLoading] = useState(false);
  const [isConfirming, setIsConfirming] = useState(false);
  const navigate = useNavigate();
  const { connectSocket } = useSocket();

  const setField = (field: keyof Form, value: string) => {
    setForm((prev) => ({ ...prev, [field]: value }));
    setErrors((prev) => ({ ...prev, [field]: undefined }));
  };

  const inputProps = (field: keyof Form) => ({
    id: field,
    value: form[field],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
      setField(field, e.target.value),
    "aria-invalid": !!errors[field],
    "aria-describedby": errors[field] ? `${field}-error` : undefined,
  });

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    const found = validate(form);
    setErrors(found);
    const [firstInvalid] = Object.keys(found);
    if (firstInvalid) {
      document.getElementById(firstInvalid)?.focus();
      return;
    }

    setIsLoading(true);
    try {
      const result = await authService.register({
        email: form.email.trim(),
        username: form.username.trim(),
        password: form.password,
        gender: form.gender,
      });
      connectSocket(result.user);
      navigate("/dashboard");
    } catch (error) {
      if (error instanceof EmailNotConfirmedError) setIsConfirming(true);
      else setErrors({ form: describeError(error) });
    } finally {
      setIsLoading(false);
    }
  };

  if (isConfirming) {
    return (
      <ConfirmEmail
        email={form.email.trim()}
        password={form.password}
        backLabel="Change my details"
        onBack={() => setIsConfirming(false)}
      />
    );
  }

  return (
    <AuthLayout
      title="Create your account"
      description="It only takes a minute."
    >
      <form onSubmit={handleRegister} className="space-y-5" noValidate>
        <Field id="username" label="Username" error={errors.username}>
          <Input
            {...inputProps("username")}
            autoComplete="username"
            maxLength={30}
            autoFocus
          />
        </Field>
        <Field id="email" label="Email" error={errors.email}>
          <Input {...inputProps("email")} type="email" autoComplete="email" />
        </Field>
        <Field id="password" label="Password" error={errors.password}>
          <PasswordInput
            {...inputProps("password")}
            autoComplete="new-password"
          />
        </Field>
        <Field
          id="confirmPassword"
          label="Confirm password"
          error={errors.confirmPassword}
        >
          <PasswordInput
            {...inputProps("confirmPassword")}
            autoComplete="new-password"
          />
        </Field>
        <Field id="gender" label="Gender" error={errors.gender}>
          <Select
            value={form.gender}
            onValueChange={(value) => setField("gender", value)}
          >
            <SelectTrigger
              id="gender"
              aria-invalid={!!errors.gender}
              aria-describedby={errors.gender ? "gender-error" : undefined}
            >
              <SelectValue placeholder="Select" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="female">Female</SelectItem>
              <SelectItem value="male">Male</SelectItem>
              <SelectItem value="other">Other</SelectItem>
              <SelectItem value="prefer-not-to-say">
                Prefer not to say
              </SelectItem>
            </SelectContent>
          </Select>
        </Field>
        {errors.form && (
          <p role="alert" className="text-sm text-destructive">
            {errors.form}
          </p>
        )}
        <Button type="submit" className="w-full" disabled={isLoading}>
          {isLoading ? "Creating account..." : "Create account"}
        </Button>
      </form>
      <p className="mt-6 text-sm text-muted-foreground">
        Already have an account?{" "}
        <Link
          to="/"
          className="font-medium text-foreground underline underline-offset-4"
        >
          Sign in
        </Link>
      </p>
    </AuthLayout>
  );
};

export default Register;
