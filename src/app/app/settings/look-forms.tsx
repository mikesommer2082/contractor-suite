"use client";

import { useActionState } from "react";
import { saveLogoAction, saveThemeAction } from "../actions";
import { FormMessage, SubmitButton } from "@/components/forms";
import { THEMES } from "@/lib/themes";

export function ThemeForm({ current }: { current: string }) {
  const [state, action] = useActionState(saveThemeAction, {});
  return (
    <form action={action} className="card stack">
      <h2>Theme</h2>
      <p className="note" style={{ margin: 0 }}>Colors for everyone in your company. Printed estimates always stay black on white.</p>
      <FormMessage state={state} />
      <div className="swatches" role="radiogroup" aria-label="Theme">
        {THEMES.map((t) => (
          <label key={t.id} className="swatch" style={{ background: t.vars["--card"], color: t.vars["--ink"] }}>
            <input type="radio" name="theme" value={t.id} defaultChecked={t.id === current} />
            <div className="bar" style={{ background: t.vars["--head-bg"], borderBottom: `3px solid ${t.vars["--accent"]}` }}>
              <span className="dot" style={{ background: t.vars["--brand"] }} />
              <span className="dot" style={{ background: t.vars["--accent"] }} />
            </div>
            <div className="label">{t.label}</div>
          </label>
        ))}
      </div>
      <SubmitButton pendingText="Saving…">Use this theme</SubmitButton>
    </form>
  );
}

export function LogoForm({ logoVersion }: { logoVersion: string | null }) {
  const [state, action] = useActionState(saveLogoAction, {});
  return (
    <div className="card stack">
      <h2>Logo</h2>
      <p className="note" style={{ margin: 0 }}>Shown at the top of every page and on printed estimates. PNG, JPG, GIF or WebP, under 300 KB. A wide logo on a white or clear background works best.</p>
      <FormMessage state={state} />
      {logoVersion ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={`/api/logo?v=${logoVersion}`} alt="Current logo" style={{ maxHeight: 80, maxWidth: 260, objectFit: "contain", background: "#fff", borderRadius: 8, padding: 6, border: "1px solid var(--line)" }} />
      ) : <p className="note" style={{ margin: 0 }}>No logo yet. Your initials show instead.</p>}
      <form action={action} className="row">
        <input name="logo" type="file" accept="image/png,image/jpeg,image/gif,image/webp" aria-label="Logo image" style={{ flex: "1 1 240px", width: "auto" }} required />
        <SubmitButton pendingText="Uploading…">{logoVersion ? "Replace logo" : "Upload logo"}</SubmitButton>
      </form>
      {logoVersion ? (
        <form action={action}>
          <input type="hidden" name="remove" value="1" />
          <SubmitButton className="btn small danger" pendingText="Removing…">Remove logo</SubmitButton>
        </form>
      ) : null}
    </div>
  );
}
