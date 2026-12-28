"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { cn } from "@/lib/format";
import { MONTHS } from "@/lib/passport-rules";

type Errors = Record<string, string[] | undefined>;

export function AuthForms({ initialTab = "login", next = null }: { initialTab?: "login" | "register"; next?: string | null }) {
  const router = useRouter();
  const [tab, setTab] = useState<"login" | "register">(initialTab);
  const [errors, setErrors] = useState<Errors>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [needsProof, setNeedsProof] = useState(false);
  const [busy, setBusy] = useState(false);
  const [forgot, setForgot] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    setMsg(null);
    const body = Object.fromEntries(new FormData(e.currentTarget));
    try {
      const res = await fetch("/api/account", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, action: tab }) });
      const data = await res.json();
      if (!res.ok) {
        setErrors(data.fields ?? {});
        setMsg(data.error);
        if (data.needsProof) setNeedsProof(true);
        return;
      }
      // Back to where they were going (e.g. checkout), otherwise show their account.
      if (next) router.replace(next);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  const err = (k: string) => errors[k]?.[0];

  if (forgot) return <ForgotPassword onDone={() => (next ? router.replace(next) : router.refresh())} onBack={() => setForgot(false)} />;

  return (
    <div className="card w-full max-w-md p-6 md:p-8">
      <div className="grid grid-cols-2 rounded-full bg-cream p-1" role="tablist">
        {(["login", "register"] as const).map((t) => (
          <button
            key={t}
            role="tab"
            aria-selected={tab === t}
            onClick={() => {
              setTab(t);
              setErrors({});
              setMsg(null);
            }}
            className={cn("rounded-full py-2.5 text-sm font-semibold transition", tab === t ? "bg-navy-950 text-white" : "text-muted")}
          >
            {t === "login" ? "Log in" : "Create Account"}
          </button>
        ))}
      </div>

      <form onSubmit={submit} noValidate className="mt-6 space-y-4">
        {msg && <p role="alert" className="rounded-xl bg-red/10 px-4 py-3 text-sm text-red">{msg}</p>}
        {tab === "register" && (
          <F label="Full name" error={err("name")}>
            <input name="name" autoComplete="name" className="field" aria-invalid={!!err("name")} />
          </F>
        )}
        <F label="Mobile number" error={err("phone")}>
          <input name="phone" type="tel" autoComplete="tel" placeholder="0300 1234567" className="field" aria-invalid={!!err("phone")} />
        </F>
        {tab === "register" && (
          <F label="Email (optional)" error={err("email")}>
            <input name="email" type="email" autoComplete="email" className="field" aria-invalid={!!err("email")} />
          </F>
        )}
        {tab === "register" && (
          <fieldset>
            <legend className="label">Birth date <span className="font-normal normal-case tracking-normal text-muted">(month and day — no year needed)</span></legend>
            <div className="grid grid-cols-[1.4fr_1fr] gap-3">
              <select name="birthMonth" aria-label="Birth month" defaultValue="" className="field" aria-invalid={!!err("birthMonth")}>
                <option value="" disabled>Month</option>
                {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
              </select>
              <input name="birthDay" type="number" inputMode="numeric" min={1} max={31} placeholder="Day" aria-label="Birth day" autoComplete="bday-day" className="field" aria-invalid={!!err("birthDay")} />
            </div>
            {(err("birthMonth") || err("birthDay")) && <span className="mt-1.5 block text-sm text-red">{err("birthMonth") ?? err("birthDay")}</span>}
          </fieldset>
        )}
        <F label="Password" error={err("password")}>
          <input name="password" type="password" autoComplete={tab === "login" ? "current-password" : "new-password"} className="field" aria-invalid={!!err("password")} />
        </F>
        {tab === "register" && !needsProof && (
          <F label="Referral code (optional)" error={err("referral")}>
            <input name="referral" placeholder="e.g. PBM-0001 (your friend's code)" autoComplete="off" className="field uppercase" aria-invalid={!!err("referral")} />
          </F>
        )}
        {tab === "register" && needsProof && (
          <F label="Past order number or repair reference" error={err("proof")}>
            <input name="proof" placeholder="PB-100001 or PBR-1001" className="field uppercase" aria-invalid={!!err("proof")} />
          </F>
        )}
        <button disabled={busy} className="btn btn-red w-full disabled:opacity-60">
          {busy ? "Please wait…" : tab === "login" ? "Log in" : "Create Account"}
        </button>
        {tab === "login" && (
          <button type="button" onClick={() => setForgot(true)} className="block w-full text-center text-sm text-blue hover:underline">
            Forgot password?
          </button>
        )}
        {tab === "register" && <p className="text-center text-xs text-muted">Already bought or repaired with us? Use the same number and we&apos;ll link your history.</p>}
      </form>
    </div>
  );
}

/** Forgot password (Dec 2026): mobile number → 6-digit code (WhatsApp / SMS / email, or from staff in store) → new password. */
function ForgotPassword({ onDone, onBack }: { onDone: () => void; onBack: () => void }) {
  const [step, setStep] = useState<"phone" | "code">("phone");
  const [phone, setPhone] = useState("");
  const [autoSend, setAutoSend] = useState(true);
  const [haveCode, setHaveCode] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const err = (k: string) => errors[k]?.[0];

  async function call(body: Record<string, unknown>) {
    setBusy(true);
    setErrors({});
    setMsg(null);
    try {
      const res = await fetch("/api/account", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await res.json();
      if (!res.ok) {
        setErrors(data.fields ?? {});
        setMsg(data.error);
        return null;
      }
      return data;
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card w-full max-w-md p-6 md:p-8">
      <h2 className="text-xl font-semibold">Reset your password</h2>
      {step === "phone" ? (
        <form
          key="phone"
          noValidate
          className="mt-5 space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            const data = await call({ action: "forgot", phone });
            if (data) {
              setHaveCode(false);
              setAutoSend(Boolean(data.autoSend));
              setStep("code");
            }
          }}
        >
          <p className="text-sm text-muted">Enter the mobile number of your account. We&apos;ll send you a 6-digit code.</p>
          {msg && <p role="alert" className="rounded-xl bg-red/10 px-4 py-3 text-sm text-red">{msg}</p>}
          <F label="Mobile number" error={err("phone")}>
            <input value={phone} onChange={(e) => setPhone(e.target.value)} type="tel" autoComplete="tel" placeholder="0300 1234567" className="field" aria-invalid={!!err("phone")} />
          </F>
          <button disabled={busy} className="btn btn-red w-full disabled:opacity-60">{busy ? "Please wait…" : "Send me a code"}</button>
          {/* A code from staff in store: go straight to entering it (asking for a new one would cancel it). */}
          <button
            type="button"
            onClick={() => {
              if (phone.replace(/\D/g, "").length < 10) {
                setErrors({ phone: ["Enter your mobile number first"] });
                return;
              }
              setHaveCode(true);
              setStep("code");
            }}
            className="block w-full text-center text-sm text-blue hover:underline"
          >
            I already have a code from the shop
          </button>
        </form>
      ) : (
        <form
          key="code"
          noValidate
          className="mt-5 space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            const f = Object.fromEntries(new FormData(e.currentTarget));
            if (f.password !== f.confirm) {
              setErrors({ confirm: ["The passwords don't match"] });
              return;
            }
            const data = await call({ action: "reset", phone, code: f.code, password: f.password });
            if (data) onDone();
          }}
        >
          <p className="rounded-xl bg-white/5 px-4 py-3 text-sm text-muted">
            {haveCode
              ? `Enter the 6-digit code the shop gave you for ${phone}.`
              : autoSend
                ? `If ${phone} has an account, a code is on its way by WhatsApp, SMS or email. It works for 15 minutes. No code? Staff in store can always give you one. New here? Go back and create an account instead.`
                : `Visit or call PB Mobiles and our staff will give you a code for ${phone} after checking it's you. New here? Go back and create an account instead.`}
          </p>
          {msg && <p role="alert" className="rounded-xl bg-red/10 px-4 py-3 text-sm text-red">{msg}</p>}
          <F label="6-digit code" error={err("code")}>
            <input name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="123456" className="field font-mono tracking-[0.4em]" aria-invalid={!!err("code")} />
          </F>
          <F label="New password" error={err("password")}>
            <input name="password" type="password" autoComplete="new-password" className="field" aria-invalid={!!err("password")} />
          </F>
          <F label="Confirm new password" error={err("confirm")}>
            <input name="confirm" type="password" autoComplete="new-password" className="field" aria-invalid={!!err("confirm")} />
          </F>
          <button disabled={busy} className="btn btn-red w-full disabled:opacity-60">{busy ? "Please wait…" : "Save new password & log in"}</button>
          <button
            type="button"
            onClick={() => {
              setHaveCode(false);
              setStep("phone");
            }}
            className="block w-full text-center text-sm text-blue hover:underline"
          >
            Change number or send a new code
          </button>
        </form>
      )}
      <button type="button" onClick={onBack} className="mt-4 block w-full text-center text-sm text-muted hover:text-ink">← Back to log in</button>
    </div>
  );
}

function F({ label, error, children }: { label: string; error?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      {children}
      {error && <span className="mt-1.5 block text-sm text-red">{error}</span>}
    </label>
  );
}

export function LogoutButton() {
  const router = useRouter();
  return (
    <button
      onClick={async () => {
        await fetch("/api/account", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "logout" }) });
        router.refresh();
      }}
      className="btn btn-ghost-light !py-2.5 !text-sm"
    >
      Log out
    </button>
  );
}
