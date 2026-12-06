import { createFileRoute } from "@tanstack/react-router";
import { useEffect } from "react";
import * as React from "react";
import { createRoot } from "react-dom/client";
import htm from "htm";
import css from "../vypusk.css?raw";
import code from "../vypusk-client.txt?raw";

export const Route = createFileRoute("/")({ component: Home });

function Home() {
  useEffect(() => {
    const w = window as Window & { React?: typeof React; ReactDOM?: { createRoot: typeof createRoot }; htm?: typeof htm };
    w.React = React;
    w.ReactDOM = { createRoot };
    w.htm = htm;
    const s = document.createElement("script");
    s.text = code;
    document.body.appendChild(s);
    return () => s.remove();
  }, []);

  return (
    <>
      <style>{css}</style>
      <div id="r" />
    </>
  );
}
