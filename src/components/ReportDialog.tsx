import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/use-toast";
import { useBlocks } from "@/contexts/BlockContext";
import { describeError } from "@/lib/errors";
import type { Person } from "@/services/contacts";
import { sendReport } from "@/services/reports";

const REASONS = [
  ["spam", "Spam or scam"],
  ["harassment", "Harassment or threats"],
  ["inappropriate", "Inappropriate content"],
  ["impersonation", "Pretends to be someone else"],
  ["other", "Something else"],
];

interface ReportDialogProps {
  person: Person;
  hasChat: boolean; // There may be messages to include
  isOpen: boolean;
  onClose: () => void;
  onCloseAutoFocus: (event: Event) => void;
}

interface ReportFormProps
  extends Pick<ReportDialogProps, "person" | "hasChat" | "onClose"> {
  isSending: boolean;
  setIsSending: (isSending: boolean) => void;
}

const ReportForm = ({
  person,
  hasChat,
  onClose,
  isSending,
  setIsSending,
}: ReportFormProps) => {
  const { toast } = useToast();
  const { isBlocked, block } = useBlocks();
  const [reason, setReason] = useState("");
  const [details, setDetails] = useState("");
  const [includeMessages, setIncludeMessages] = useState(hasChat);
  const [alsoBlock, setAlsoBlock] = useState(true);
  const [error, setError] = useState("");
  const canBlock = !isBlocked(person.id);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (isSending) return;
    if (!reason) {
      setError("Choose a reason.");
      return;
    }
    setError("");
    setIsSending(true);
    try {
      await sendReport(person.id, { reason, details, includeMessages });
    } catch (failure) {
      setError(describeError(failure));
      return;
    } finally {
      setIsSending(false);
    }
    toast({
      title: "Report sent",
      description: `Thank you. ${person.username} is not told about it.`,
    });
    onClose();
    if (canBlock && alsoBlock) block(person);
  };

  return (
    <form onSubmit={submit} className="space-y-5">
      <RadioGroup
        value={reason}
        onValueChange={setReason}
        aria-label="Reason"
        className="gap-1"
      >
        {REASONS.map(([value, label]) => (
          <Label
            key={value}
            className="flex min-h-9 cursor-pointer items-center gap-3 font-normal"
          >
            <RadioGroupItem value={value} />
            {label}
          </Label>
        ))}
      </RadioGroup>
      <div className="space-y-2">
        <Label htmlFor="report-details">What happened? (optional)</Label>
        <Textarea
          id="report-details"
          value={details}
          onChange={(e) => setDetails(e.target.value)}
          maxLength={1000}
          rows={3}
        />
      </div>
      <div className="space-y-1">
        {hasChat && (
          <Label className="flex min-h-9 cursor-pointer items-center gap-3 font-normal leading-snug">
            <Checkbox
              checked={includeMessages}
              onCheckedChange={(checked) =>
                setIncludeMessages(checked === true)
              }
            />
            Include the last 20 messages of this chat
          </Label>
        )}
        {canBlock && (
          <Label className="flex min-h-9 cursor-pointer items-center gap-3 font-normal leading-snug">
            <Checkbox
              checked={alsoBlock}
              onCheckedChange={(checked) => setAlsoBlock(checked === true)}
            />
            <span className="min-w-0 [overflow-wrap:anywhere]">
              Also block {person.username}
            </span>
          </Label>
        )}
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <DialogFooter className="gap-2 sm:space-x-0">
        <Button
          type="button"
          variant="outline"
          onClick={onClose}
          disabled={isSending}
        >
          Cancel
        </Button>
        <Button type="submit" variant="destructive" aria-disabled={isSending}>
          {isSending ? "Sending..." : "Send report"}
        </Button>
      </DialogFooter>
    </form>
  );
};

const ReportDialog = ({
  isOpen,
  onCloseAutoFocus,
  ...form
}: ReportDialogProps) => {
  // Closing it meanwhile would hide whether it was sent
  const [isSending, setIsSending] = useState(false);
  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => !open && !isSending && form.onClose()}
    >
      <DialogContent
        className="max-h-dvh overflow-y-auto focus:outline-none sm:max-w-md"
        onOpenAutoFocus={(event) => {
          // Not the text field, which comes after the reasons
          event.preventDefault();
          (event.currentTarget as HTMLElement).focus();
        }}
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <DialogHeader>
          <DialogTitle className="pr-6 leading-tight">
            Report {form.person.username}?
          </DialogTitle>
          <DialogDescription>
            Your report goes to the people who run VoiceConnect.
          </DialogDescription>
        </DialogHeader>
        <ReportForm
          {...form}
          isSending={isSending}
          setIsSending={setIsSending}
        />
      </DialogContent>
    </Dialog>
  );
};

export default ReportDialog;
