"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Check, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { ConfirmSheet } from "@/components/common";
import { MESSAGE_USE_KEYS, messageUse, type MessageUse, type StoreFacts } from "@/lib/message-templates";
import { deleteMessageTemplateAction, pickMessageTemplateAction } from "@/server/actions/message-templates";
import type { MessageTemplateInfo } from "@/server/services/message-templates";

import { TemplateSheet, type TemplateDraft } from "./TemplateSheet";

/** Every WhatsApp message the team sends, grouped by where it is sent from. */
export function TemplatesManager({ templates, facts }: { templates: MessageTemplateInfo[]; facts: StoreFacts }) {
  const router = useRouter();
  const [draft, setDraft] = React.useState<TemplateDraft | null>(null);
  const [busy, setBusy] = React.useState(false);

  async function run(work: Promise<{ ok: boolean; error?: string }>, done: string) {
    setBusy(true);
    const r = await work.catch(() => null);
    setBusy(false);
    if (!r?.ok) {
      toast.error(r?.error ?? "No connection. Please try again.");
      return;
    }
    toast.success(done);
    router.refresh();
  }

  const groups = [...new Set(MESSAGE_USE_KEYS.map((u) => messageUse(u).group))];
  return (
    <div className="max-w-2xl space-y-8">
      {groups.map((group) => (
        <section key={group} className="space-y-3">
          <h2 className="text-base font-semibold">{group}</h2>
          <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
            {MESSAGE_USE_KEYS.filter((u) => messageUse(u).group === group).map((use) => (
              <UseRow
                key={use}
                use={use}
                own={templates.filter((t) => t.use === use)}
                busy={busy}
                onEdit={setDraft}
                onPick={(id, name) => run(pickMessageTemplateAction({ use, id }), `“${name}” is in use.`)}
                onDelete={(t) => run(deleteMessageTemplateAction({ id: t.id }), `“${t.name}” deleted.`)}
              />
            ))}
          </ul>
        </section>
      ))}
      <TemplateSheet draft={draft} facts={facts} onClose={() => setDraft(null)} />
    </div>
  );
}

function UseRow({
  use,
  own,
  busy,
  onEdit,
  onPick,
  onDelete,
}: {
  use: MessageUse;
  own: MessageTemplateInfo[];
  busy: boolean;
  onEdit: (draft: TemplateDraft) => void;
  onPick: (id: string | null, name: string) => void;
  onDelete: (t: MessageTemplateInfo) => Promise<void>;
}) {
  const info = messageUse(use);
  const standardInUse = !own.some((t) => t.inUse);
  const copy = (body: string) => onEdit({ use, name: own.length === 0 ? "Our message" : `Our message ${own.length + 1}`, body });
  return (
    <li className="space-y-3 p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-sm font-medium">{info.label}</h3>
          <p className="text-xs text-muted-foreground">{info.when}</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => copy(info.text)} aria-label={`New message for ${info.label}`}>
          <Plus aria-hidden /> New
        </Button>
      </div>
      <ul className="space-y-2">
        <Text name="Standard" body={info.text} inUse={standardInUse} busy={busy} onPick={() => onPick(null, "Standard")}>
          <IconButton label={`Edit a copy of Standard for ${info.label}`} onClick={() => copy(info.text)}>
            <Pencil aria-hidden className="size-4" />
          </IconButton>
        </Text>
        {own.map((t) => (
          <Text key={t.id} name={t.name} body={t.body} inUse={t.inUse} busy={busy} onPick={() => onPick(t.id, t.name)}>
            <IconButton label={`Edit ${t.name}`} onClick={() => onEdit({ id: t.id, use, name: t.name, body: t.body })}>
              <Pencil aria-hidden className="size-4" />
            </IconButton>
            <ConfirmSheet
              destructive
              title={`Delete “${t.name}”?`}
              description={t.inUse ? "It is in use. The standard message is sent instead." : "This can't be undone."}
              confirmLabel="Delete"
              onConfirm={() => onDelete(t)}
              trigger={
                <button
                  type="button"
                  aria-label={`Delete ${t.name}`}
                  className="inline-flex size-10 items-center justify-center rounded-lg text-muted-foreground outline-none hover:bg-muted hover:text-destructive focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                  <Trash2 aria-hidden className="size-4" />
                </button>
              }
            />
          </Text>
        ))}
      </ul>
    </li>
  );
}

function Text({
  name,
  body,
  inUse,
  busy,
  onPick,
  children,
}: {
  name: string;
  body: string;
  inUse: boolean;
  busy: boolean;
  onPick: () => void;
  children: React.ReactNode;
}) {
  return (
    <li className="flex items-center gap-1 rounded-lg bg-muted/50 py-1.5 pr-1.5 pl-3">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{name}</p>
        <p className="truncate text-xs text-muted-foreground">{body.replace(/\s+/g, " ")}</p>
      </div>
      {inUse ? (
        <span className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full bg-success/10 px-2.5 text-xs font-medium text-success">
          <Check aria-hidden className="size-3.5" /> In use
        </span>
      ) : (
        <Button variant="outline" size="sm" disabled={busy} onClick={onPick} aria-label={`Use ${name}`}>
          Use
        </Button>
      )}
      {children}
    </li>
  );
}

function IconButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg text-muted-foreground outline-none hover:bg-background hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      {children}
    </button>
  );
}
