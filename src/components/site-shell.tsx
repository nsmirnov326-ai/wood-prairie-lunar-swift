import { Link, useRouterState } from "@tanstack/react-router";
import { Menu, X } from "lucide-react";
import { useState } from "react";
import { SECTIONS } from "@/lib/content";

function GateMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 40" className={className} aria-hidden="true">
      <path
        fill="currentColor"
        d="M2 38V22h8v-6h4v6h6V10h4v4h4V8h8v6h4V10h4v12h6v-6h4v6h8v16H46v-8c0-4.4-3.6-8-8-8h-4c-4.4 0-8 3.6-8 8v8H2zm18-4h4v-6c0-2.2 1.8-4 4-4h4c2.2 0 4 1.8 4 4v6h4V18H20v16z"
      />
    </svg>
  );
}

export function SiteShell({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const path = useRouterState({ select: (s) => s.location.pathname });

  return (
    <div className="min-h-screen">
      <div className="bg-brick text-paper">
        <p className="mx-auto max-w-6xl px-4 py-2 text-center text-sm leading-snug">
          Учебный выпуск. Тексты — образцы вёрстки, не сообщения о реальных событиях города.
        </p>
      </div>
      <header className="border-b border-line bg-paper">
        <div className="mx-auto flex max-w-6xl items-end justify-between gap-4 px-4 pt-5 pb-3">
          <Link to="/" className="group flex items-center gap-3">
            <span className="text-brick">
              <GateMark className="h-10 w-16" />
            </span>
            <span>
              <span className="block font-serif text-2xl leading-none tracking-tight text-navy sm:text-3xl">
                Красноармейск Сегодня
              </span>
              <span className="mt-1 block text-xs tracking-wide text-muted uppercase">
                Городской выпуск · Московская область
              </span>
            </span>
          </Link>
          <button
            type="button"
            className="mb-1 grid h-11 w-11 place-items-center border border-line text-navy md:hidden"
            aria-expanded={open}
            aria-label={open ? "Закрыть меню" : "Открыть меню"}
            onClick={() => setOpen((v) => !v)}
          >
            {open ? <X size={20} /> : <Menu size={20} />}
          </button>
        </div>
        <nav
          className={`${open ? "block" : "hidden"} border-t border-line md:block`}
          aria-label="Разделы"
        >
          <ul className="mx-auto flex max-w-6xl flex-col md:flex-row md:gap-1 md:px-2">
            {SECTIONS.map((item) => {
              const active = item.href === "/" ? path === "/" : path.startsWith(item.href);
              return (
                <li key={item.href}>
                  <Link
                    to={item.href}
                    onClick={() => setOpen(false)}
                    className={`block px-4 py-3 text-sm font-semibold tracking-wide uppercase md:py-3 ${
                      active ? "bg-navy text-paper" : "text-navy hover:bg-paper-2"
                    }`}
                  >
                    {item.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-8">{children}</main>
      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-8 text-sm text-muted sm:flex-row sm:items-center sm:justify-between">
          <p>Красноармейск Сегодня · городской информационный выпуск</p>
          <Link to="/about" className="text-navy underline-offset-2 hover:underline">
            О редакции
          </Link>
        </div>
      </footer>
    </div>
  );
}

export function Kicker({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-xs font-semibold tracking-widest text-brick uppercase">{children}</p>
  );
}
