import type { ComponentChildren } from "preact";
import { useToasts } from "../ui";
import { IconFork } from "./icons";

export function Toaster() {
  const list = useToasts();
  return (
    <div class="toaster" role="status" aria-live="polite">
      {list.map((t) => (
        <div key={t.id} class={`toast ${t.kind}`} data-testid="toast">
          {t.msg}
        </div>
      ))}
    </div>
  );
}

export function ConfirmDialog(props: {
  title: string;
  body?: string;
  confirmLabel: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm(): void;
  onCancel(): void;
}) {
  return (
    <div class="overlay" role="dialog" aria-modal="true" aria-label={props.title} data-testid="confirm-dialog">
      <div class="dialog">
        <h2>{props.title}</h2>
        {props.body && <p>{props.body}</p>}
        <div class="dialog-actions">
          <button class="btn ghost" onClick={props.onCancel} data-testid="confirm-cancel">
            {props.cancelLabel ?? "取消"}
          </button>
          <button
            class={`btn ${props.danger ? "danger" : "primary"}`}
            onClick={props.onConfirm}
            data-testid="confirm-ok"
          >
            {props.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export function EmptyState(props: { title: string; body: string; action?: { label: string; onClick(): void } }) {
  return (
    <div class="empty" data-testid="empty-state">
      <div class="empty-art" aria-hidden="true">
        <IconFork width={44} height={44} />
      </div>
      <h2>{props.title}</h2>
      <p>{props.body}</p>
      {props.action && (
        <button class="btn primary" onClick={props.action.onClick} data-testid="empty-action">
          {props.action.label}
        </button>
      )}
    </div>
  );
}

export function Banner(props: { kind?: "warn" | "error" | "info"; children: ComponentChildren; testid?: string }) {
  return (
    <div class={`banner ${props.kind ?? "info"}`} role="alert" data-testid={props.testid}>
      {props.children}
    </div>
  );
}

export function Sticker(props: { src: string; alt: string; class?: string }) {
  return <img class={`sticker ${props.class ?? ""}`} src={props.src} alt={props.alt} draggable={false} />;
}
