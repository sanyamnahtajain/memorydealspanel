"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { cn } from "@/lib/utils";
import { useIsMobile } from "@/components/common";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Spinner } from "@/components/ui/spinner";
import {
  MESSAGE_MAX,
  MESSAGE_VARIABLES,
  TEMPLATE_NAME_MAX,
  fillTemplate,
  messageProblem,
  messageUse,
  previewValues,
  type MessageUse,
  type StoreFacts,
} from "@/lib/message-templates";
import { saveMessageTemplateAction } from "@/server/actions/message-templates";

export interface TemplateDraft {
  /** Absent = a new text. */
  id?: string;
  use: MessageUse;
  name: string;
  body: string;
}

/** Write or change one message. Saving puts it in use. */
export function TemplateSheet({
  draft,
  facts,
  onClose,
}: {
  /** Null = closed. */
  draft: TemplateDraft | null;
  facts: StoreFacts;
  onClose: () => void;
}) {
  const isMobile = useIsMobile();
  return (
    <Sheet open={draft !== null} onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        side={isMobile ? "bottom" : "right"}
        className={cn("flex flex-col gap-0 p-0", isMobile ? "max-h-[92dvh] rounded-t-2xl" : "w-full sm:max-w-md")}
      >
        {draft ? <Form key={`${draft.use}:${draft.id ?? "new"}`} draft={draft} facts={facts} onClose={onClose} /> : null}
      </SheetContent>
    </Sheet>
  );
}

function Form({ draft, facts, onClose }: { draft: TemplateDraft; facts: StoreFacts; onClose: () => void }) {
  const router = useRouter();
  const info = messageUse(draft.use);
  const [name, setName] = React.useState(draft.name);
  const [body, setBody] = React.useState(draft.body);
  const [saving, setSaving] = React.useState(false);
  const ref = React.useRef<HTMLTextAreaElement>(null);
  const problem = messageProblem(body, draft.use);

  function insert(token: string) {
    const el = ref.current;
    const from = el?.selectionStart ?? body.length;
    const to = el?.selectionEnd ?? body.length;
    const next = body.slice(0, from) + token + body.slice(to);
    // Never cut a variable in half at the length limit.
    if (next.length > MESSAGE_MAX) return;
    setBody(next);
    // Put the cursor after the variable once the new text is in place.
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(from + token.length, from + token.length);
    });
  }

  async function save() {
    setSaving(true);
    const r = await saveMessageTemplateAction({ id: draft.id, use: draft.use, name, body }).catch(() => null);
    setSaving(false);
    if (!r || !r.ok) {
      toast.error(r ? r.error : "No connection. Please try again.");
      return;
    }
    toast.success("Message saved and in use.");
    onClose();
    router.refresh();
  }

  return (
    <>
      <SheetHeader className="border-b border-border px-5 pt-5 pb-4">
        <SheetTitle>{info.label}</SheetTitle>
        <SheetDescription>{info.when}</SheetDescription>
      </SheetHeader>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
        <div className="space-y-2">
          <Label htmlFor="template-name">Name</Label>
          <Input
            id="template-name"
            value={name}
            maxLength={TEMPLATE_NAME_MAX}
            onChange={(e) => setName(e.target.value)}
            className="h-11 text-base"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="template-body">Message</Label>
          <textarea
            ref={ref}
            id="template-body"
            value={body}
            onChange={(e) => setBody(e.target.value)}
            maxLength={MESSAGE_MAX}
            rows={9}
            aria-invalid={problem ? true : undefined}
            aria-describedby="template-help"
            className={cn(
              "w-full rounded-lg border bg-background px-3 py-2 text-base outline-none focus-visible:ring-3 md:text-sm",
              problem
                ? "border-destructive focus-visible:ring-destructive/30"
                : "border-input focus-visible:border-ring focus-visible:ring-ring/40",
            )}
          />
          <div role="group" aria-label="Add a variable" className="flex flex-wrap gap-2">
            {info.variables.map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => insert(`{${v}}`)}
                className="h-9 rounded-full border border-border bg-background px-3 text-xs font-medium outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                {MESSAGE_VARIABLES[v].label}
              </button>
            ))}
          </div>
          <p id="template-help" className={cn("text-xs", problem ? "text-destructive" : "text-muted-foreground")}>
            {problem ??
              "Words in { } are filled in for each customer. A line is left out when there is nothing to fill in, such as an empty cart."}
          </p>
        </div>
        {problem ? null : <MessagePreview text={body} facts={facts} />}
      </div>
      <div className="border-t border-border px-5 pt-3 pb-[max(env(safe-area-inset-bottom),0.75rem)]">
        <Button
          onClick={save}
          disabled={saving || Boolean(problem) || name.trim().length < 2}
          aria-busy={saving || undefined}
          className="h-11 w-full"
        >
          {saving ? <Spinner className="size-4" /> : null}
          Save and use
        </Button>
      </div>
    </>
  );
}

/** The finished message with example details, as the customer would read it. */
export function MessagePreview({ text, facts }: { text: string; facts: StoreFacts }) {
  return (
    <div>
      <p className="mb-1 text-xs font-medium text-muted-foreground">What the customer sees</p>
      <p className="rounded-xl rounded-tl-sm bg-success/10 px-3 py-2 text-sm whitespace-pre-wrap [overflow-wrap:anywhere]">
        {fillTemplate(text, previewValues(facts))}
      </p>
    </div>
  );
}
