import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  CODE_LENGTH,
  CODE_MINUTES,
  MIN_PASSWORD,
  isOwnerEmail,
  logIn,
  looksLikeEmail,
  pendingFromError,
  resendCode,
  signUp,
  unlockAdmin,
  verifyEmail,
  type AuthMode,
  type AuthSnapshot,
  type AuthUser,
  type PendingVerification,
} from "../lib/auth";
import { ApiError } from "../lib/api";
import { cn } from "../utils/cn";
import { ModalFrame } from "./bits";
import { LockIcon, Spinner } from "./icons";

type Tab = "login" | "signup";

const INPUT = "w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2.5";

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block text-sm">
      <span className="mb-1 flex items-baseline justify-between gap-3 text-zinc-400">
        {label}
        {hint && <span className="text-[11px] text-zinc-500">{hint}</span>}
      </span>
      {children}
    </label>
  );
}

function SecretInput({
  value,
  onChange,
  placeholder,
  autoComplete,
  autoFocus,
  mono,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  autoComplete: string;
  autoFocus?: boolean;
  mono?: boolean;
}) {
  const [shown, setShown] = useState(false);
  return (
    <span className="relative block">
      <input
        type={shown ? "text" : "password"}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        autoComplete={autoComplete}
        autoFocus={autoFocus}
        spellCheck={false}
        className={cn(INPUT, "pr-16", mono && "font-desk tracking-wide")}
      />
      <button
        type="button"
        onClick={() => setShown((v) => !v)}
        aria-label={shown ? "Hide" : "Show"}
        className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg px-2 py-1 text-xs text-zinc-400 hover:text-white"
      >
        {shown ? "Hide" : "Show"}
      </button>
    </span>
  );
}

/** Log in / Sign up. */
export function AuthModal({
  initialTab,
  mode,
  onClose,
  onAuthed,
}: {
  initialTab: Tab;
  mode: AuthMode;
  onClose: () => void;
  onAuthed: (next: AuthSnapshot, kind: Tab) => void;
}) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [adminKey, setAdminKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // Set once a sign-up is waiting for its emailed code.
  const [pending, setPending] = useState<PendingVerification | null>(null);

  // The owner's address is reserved: creating it needs the admin secret key. The server says when.
  const [reservedEmail, setReservedEmail] = useState("");
  const typedEmail = email.trim().toLowerCase();
  const reserved = useMemo(
    () => tab === "signup" && looksLikeEmail(typedEmail) && (typedEmail === reservedEmail || isOwnerEmail(typedEmail)),
    [tab, typedEmail, reservedEmail],
  );

  function switchTab(next: Tab) {
    setTab(next);
    setError("");
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError("");

    if (tab === "signup") {
      if (password !== confirm) {
        setError("The two passwords do not match.");
        return;
      }
      if (reserved && !adminKey.trim()) {
        setError("Enter the admin secret key to create the owner account.");
        return;
      }
    }

    setBusy(true);
    try {
      if (tab === "signup") {
        // No account yet: the emailed code has to be entered first.
        setPending(await signUp(mode, { name, email, password, adminKey: reserved ? adminKey : undefined }));
      } else {
        onAuthed(await logIn(mode, email, password), "login");
      }
    } catch (err) {
      // Right password, but the email was never verified: go back to the code step.
      const resume = pendingFromError(err);
      if (err instanceof ApiError && err.code === "ADMIN_KEY_REQUIRED") setReservedEmail(typedEmail);
      if (resume) setPending(resume);
      else setError(err instanceof Error ? err.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  }

  if (pending) {
    return (
      <VerifyStep
        pending={pending}
        mode={mode}
        onClose={onClose}
        onPending={setPending}
        onBack={() => {
          setPending(null);
          setError("");
        }}
        onVerified={(next) => onAuthed(next, "signup")}
      />
    );
  }

  return (
    <ModalFrame title={tab === "login" ? "Log in" : "Create account"} kicker="Account" onClose={onClose}>
      <div className="mb-5 grid grid-cols-2 gap-1 rounded-full border border-white/10 bg-black/40 p-1" role="tablist">
        {(
          [
            ["login", "Log in"],
            ["signup", "Sign up"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => switchTab(id)}
            className={cn(
              "rounded-full px-4 py-2 text-sm font-medium",
              tab === id ? "bg-cyan-300 text-black" : "text-zinc-300 hover:text-white",
            )}
          >
            {label}
          </button>
        ))}
      </div>

      <form onSubmit={submit} className="space-y-3" noValidate>
        {tab === "signup" && (
          <Field label="Full name">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoComplete="name"
              placeholder="Your name"
              className={INPUT}
            />
          </Field>
        )}

        <Field label="Email">
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            placeholder="you@example.com"
            autoFocus
            spellCheck={false}
            className={INPUT}
          />
        </Field>

        <Field label="Password" hint={tab === "signup" ? `At least ${MIN_PASSWORD} characters` : undefined}>
          <SecretInput
            value={password}
            onChange={setPassword}
            autoComplete={tab === "login" ? "current-password" : "new-password"}
            placeholder={tab === "login" ? "Your password" : "Choose a password"}
          />
        </Field>

        {tab === "signup" && (
          <Field label="Confirm password">
            <SecretInput value={confirm} onChange={setConfirm} autoComplete="new-password" placeholder="Repeat it" />
          </Field>
        )}

        {reserved && (
          <div className="panel-in rounded-2xl border border-violet-300/30 bg-violet-400/[0.07] p-3.5">
            <p className="flex items-center gap-2 font-display text-sm font-bold text-violet-100">
              <LockIcon className="h-4 w-4" />
              Reserved for the shop owner
            </p>
            <p className="mt-1 text-xs leading-relaxed text-violet-100/75">
              Only the owner can create this account. Enter the admin secret key to continue.
            </p>
            <div className="mt-3">
              <Field label="Admin secret key">
                <SecretInput
                  value={adminKey}
                  onChange={setAdminKey}
                  autoComplete="off"
                  placeholder="Your secret key"
                  mono
                />
              </Field>
            </div>
          </div>
        )}

        {error && (
          <p role="alert" className="rounded-xl border border-rose-300/35 bg-rose-400/[0.08] px-3 py-2 text-sm text-rose-100">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={busy}
          className="btn-primary flex w-full items-center justify-center gap-2 rounded-xl py-3 text-sm font-semibold text-white disabled:cursor-wait disabled:opacity-70"
        >
          {busy && <Spinner />}
          {tab === "login" ? "Log in" : "Create account"}
        </button>

        <p className="text-center text-sm text-zinc-400">
          {tab === "login" ? "New here?" : "Already have an account?"}{" "}
          <button
            type="button"
            onClick={() => switchTab(tab === "login" ? "signup" : "login")}
            className="text-cyan-300 underline-offset-4 hover:underline"
          >
            {tab === "login" ? "Create an account" : "Log in"}
          </button>
        </p>

        {mode === "local" && (
          <p className="border-t border-white/8 pt-3 text-xs leading-relaxed text-zinc-500">
            The shop server is offline, so accounts are kept in this browser only and will not follow you to another
            device. Your password is stored as a salted hash, never as text.
          </p>
        )}
      </form>
    </ModalFrame>
  );
}

/** "Check your email": the 6-digit code that turns a sign-up into an account. */
function VerifyStep({
  pending,
  mode,
  onClose,
  onPending,
  onBack,
  onVerified,
}: {
  pending: PendingVerification;
  mode: AuthMode;
  onClose: () => void;
  onPending: (next: PendingVerification) => void;
  onBack: () => void;
  onVerified: (next: AuthSnapshot) => void;
}) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [wait, setWait] = useState(pending.resendIn);

  // Count down to when another code may be requested.
  useEffect(() => setWait(pending.resendIn), [pending]);
  useEffect(() => {
    if (wait <= 0) return;
    const id = window.setTimeout(() => setWait((seconds) => seconds - 1), 1000);
    return () => window.clearTimeout(id);
  }, [wait]);

  async function verify(value: string) {
    if (busy) return;
    setError("");
    setNotice("");
    setBusy(true);
    try {
      onVerified(await verifyEmail(mode, pending.pendingId, value));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not check that code.");
      setCode("");
    } finally {
      setBusy(false);
    }
  }

  async function resend() {
    if (sending || wait > 0) return;
    setError("");
    setNotice("");
    setSending(true);
    try {
      const next = await resendCode(mode, pending.pendingId);
      onPending(next);
      setCode("");
      setNotice(next.delivery === "email" ? "A new code is on its way. Earlier codes no longer work." : "A new code was generated. Earlier codes no longer work.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send a new code.");
    } finally {
      setSending(false);
    }
  }

  function onCode(value: string) {
    const digits = value.replace(/\D/g, "").slice(0, CODE_LENGTH);
    setCode(digits);
    setError("");
    // Typing or pasting the last digit submits straight away.
    if (digits.length === CODE_LENGTH) void verify(digits);
  }

  return (
    <ModalFrame title="Verify your email" kicker="Account" onClose={onClose}>
      <form
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          void verify(code);
        }}
        className="space-y-4"
        noValidate
      >
        {pending.delivery === "email" && (
          <p className="text-sm leading-relaxed text-zinc-300">
            We sent a {CODE_LENGTH}-digit code to <span className="font-medium text-white">{pending.email}</span>. Enter
            it below to finish creating your account.
          </p>
        )}

        {pending.delivery === "console" && (
          <div className="rounded-2xl border border-amber-300/40 bg-amber-400/[0.07] p-3.5">
            <p className="font-display text-sm font-bold text-amber-100">No code was sent</p>
            <p className="mt-1 text-sm leading-relaxed text-amber-50/85">
              The shop has not finished setting up email, so nothing was sent to{" "}
              <span className="font-medium text-white">{pending.email}</span>. Please try again later.
            </p>
          </div>
        )}

        {pending.delivery === "preview" && pending.preview && (
          <div className="rounded-2xl border-2 border-dashed border-amber-300/50 bg-amber-400/[0.06] p-3.5">
            <p className="flex flex-wrap items-center gap-2">
              <span className="rounded-md bg-amber-300 px-2 py-0.5 font-desk text-[10px] font-bold uppercase tracking-[0.16em] text-black">
                Preview mode
              </span>
              <span className="font-desk text-[10px] uppercase tracking-[0.16em] text-amber-200/85">No email was sent</span>
            </p>
            <p className="mt-2 text-sm leading-relaxed text-amber-50/85">
              This page is running without the shop server, so it cannot send email. This is the message that would go
              to <span className="font-medium text-white">{pending.email}</span>:
            </p>
            <div className="mt-3 rounded-xl border border-white/10 bg-[#120e1f] p-4">
              <p className="font-desk text-[10px] uppercase tracking-[0.24em] text-cyan-300">BLOXXY SHOP</p>
              <p className="mt-1 text-xs text-zinc-500">
                Subject: {pending.preview.code} is your BLOXXY SHOP verification code
              </p>
              <p className="mt-3 text-sm leading-relaxed text-zinc-300">
                Hi {pending.preview.name}, enter this code on the sign-up screen to finish creating your account.
              </p>
              <p
                data-preview-code
                className="mt-3 font-desk text-3xl font-semibold tracking-[0.32em] text-white"
              >
                {pending.preview.code}
              </p>
            </div>
          </div>
        )}

        <Field label="Verification code" hint={`${CODE_LENGTH} digits`}>
          <input
            value={code}
            onChange={(e) => onCode(e.target.value)}
            inputMode="numeric"
            autoComplete="one-time-code"
            autoFocus
            maxLength={CODE_LENGTH + 4}
            placeholder="••••••"
            aria-label="Verification code"
            disabled={busy}
            className={cn(INPUT, "py-3 text-center font-desk text-2xl tracking-[0.5em] placeholder:tracking-[0.4em]")}
          />
        </Field>

        {error && (
          <p role="alert" className="rounded-xl border border-rose-300/35 bg-rose-400/[0.08] px-3 py-2 text-sm text-rose-100">
            {error}
          </p>
        )}
        {notice && !error && (
          <p role="status" className="rounded-xl border border-cyan-300/30 bg-cyan-400/[0.07] px-3 py-2 text-sm text-cyan-50">
            {notice}
          </p>
        )}

        <button
          type="submit"
          disabled={busy || code.length !== CODE_LENGTH}
          className="btn-primary flex w-full items-center justify-center gap-2 rounded-xl py-3 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60"
        >
          {busy && <Spinner />}
          Verify email
        </button>

        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-sm">
          <button
            type="button"
            onClick={resend}
            disabled={sending || wait > 0}
            className="text-cyan-300 underline-offset-4 hover:underline disabled:cursor-not-allowed disabled:text-zinc-500 disabled:no-underline"
          >
            {sending ? "Sending…" : wait > 0 ? `Resend code in ${wait}s` : "Resend code"}
          </button>
          <button type="button" onClick={onBack} className="text-zinc-400 underline-offset-4 hover:text-white hover:underline">
            Use a different email
          </button>
        </div>

        <p className="border-t border-white/8 pt-3 text-xs leading-relaxed text-zinc-500">
          The code works for {CODE_MINUTES} minutes and only in this browser.
          {pending.delivery === "email" && " If it has not arrived, check your spam folder."} Your account is created
          only after the code is confirmed.
        </p>
      </form>
    </ModalFrame>
  );
}

/** Second step for the owner: the secret key that opens the admin desk. */
export function AdminKeyPrompt({
  user,
  mode,
  onClose,
  onUnlocked,
}: {
  user: AuthUser;
  mode: AuthMode;
  onClose: () => void;
  onUnlocked: (next: AuthSnapshot) => void;
}) {
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      onUnlocked(await unlockAdmin(mode, key));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not check that key.");
      setKey("");
    } finally {
      setBusy(false);
    }
  }

  return (
    <ModalFrame title="Admin secret key" kicker="Owner access" onClose={onClose}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <p className="text-sm leading-relaxed text-zinc-300">
          Signed in as <span className="font-medium text-white">{user.email}</span>. Enter your secret key to open the
          admin desk.
        </p>
        <Field label="Admin secret key">
          <SecretInput
            value={key}
            onChange={setKey}
            autoComplete="off"
            placeholder="Your secret key"
            autoFocus
            mono
          />
        </Field>
        {error && (
          <p role="alert" className="rounded-xl border border-rose-300/35 bg-rose-400/[0.08] px-3 py-2 text-sm text-rose-100">
            {error}
          </p>
        )}
        <button
          type="submit"
          disabled={busy}
          className="btn-primary flex w-full items-center justify-center gap-2 rounded-xl py-3 text-sm font-semibold text-white disabled:cursor-wait disabled:opacity-70"
        >
          {busy ? <Spinner /> : <LockIcon />}
          Unlock admin desk
        </button>
        <p className="text-xs leading-relaxed text-zinc-500">
          The key is checked {mode === "server" ? "on the server" : "only for length in this preview"} and is never saved in this
          browser. The desk locks again when you log out or close the tab.
        </p>
      </form>
    </ModalFrame>
  );
}

/** Signed-in account chip with its menu. */
export function AccountMenu({
  user,
  adminUnlocked,
  onOrders,
  onAdmin,
  onLockAdmin,
  onLogout,
}: {
  user: AuthUser;
  adminUnlocked: boolean;
  onOrders: () => void;
  onAdmin: () => void;
  onLockAdmin: () => void;
  onLogout: () => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const firstName = user.name.split(" ")[0] || "Account";
  const run = (action: () => void) => () => {
    setOpen(false);
    action();
  };

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Account menu for ${user.name}`}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex items-center gap-2 rounded-full border border-white/12 bg-white/[0.04] p-1 text-sm text-zinc-100 hover:border-cyan-300/40 sm:pr-3"
      >
        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-br from-violet-400 to-cyan-300 font-display text-sm font-bold text-black">
          {firstName.charAt(0).toUpperCase()}
        </span>
        <span className="hidden max-w-[7rem] truncate sm:inline">{firstName}</span>
      </button>

      {open && (
        <div
          role="menu"
          className="panel-in absolute right-0 top-[calc(100%+0.6rem)] z-40 w-64 rounded-2xl border border-white/10 bg-[#0d0a18]/95 p-2 shadow-[0_30px_60px_-24px_rgba(0,0,0,0.95)] backdrop-blur-xl"
        >
          <div className="px-3 pb-3 pt-2">
            <p className="truncate font-display text-base font-bold">{user.name}</p>
            <p className="truncate font-desk text-[11px] text-zinc-400">{user.email}</p>
            {user.isAdmin && (
              <span className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-violet-300/35 bg-violet-400/10 px-2 py-0.5 font-desk text-[10px] uppercase tracking-[0.16em] text-violet-100">
                <LockIcon className="h-3 w-3" />
                {adminUnlocked ? "Owner · desk unlocked" : "Owner"}
              </span>
            )}
          </div>
          <div className="border-t border-white/8 pt-1">
            <MenuItem onClick={run(onOrders)}>My orders</MenuItem>
            {user.isAdmin && <MenuItem onClick={run(onAdmin)}>Admin desk</MenuItem>}
            {user.isAdmin && adminUnlocked && <MenuItem onClick={run(onLockAdmin)}>Lock admin desk</MenuItem>}
            <MenuItem onClick={run(onLogout)} danger>
              Log out
            </MenuItem>
          </div>
        </div>
      )}
    </div>
  );
}

function MenuItem({ children, onClick, danger }: { children: ReactNode; onClick: () => void; danger?: boolean }) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className={cn(
        "block w-full rounded-xl px-3 py-2 text-left text-sm hover:bg-white/[0.06]",
        danger ? "text-rose-200 hover:text-rose-100" : "text-zinc-200 hover:text-white",
      )}
    >
      {children}
    </button>
  );
}
