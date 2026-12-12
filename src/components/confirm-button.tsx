"use client";

// A submit button that asks before submitting its form.
export function ConfirmButton({ children, message, className = "btn" }: { children: React.ReactNode; message: string; className?: string }) {
  return (
    <button type="submit" className={className} onClick={(e) => { if (!window.confirm(message)) e.preventDefault(); }}>
      {children}
    </button>
  );
}
