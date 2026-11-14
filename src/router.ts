import { useEffect, useState } from "preact/hooks";

export interface Route {
  path: string;
  segments: string[];
  query: URLSearchParams;
}

function parse(): Route {
  const raw = location.hash.replace(/^#/, "") || "/map";
  const [p, q = ""] = raw.split("?");
  const path = p.startsWith("/") ? p : `/${p}`;
  return { path, segments: path.split("/").filter(Boolean), query: new URLSearchParams(q) };
}

export function useRoute(): Route {
  const [r, setR] = useState<Route>(parse);
  useEffect(() => {
    const h = () => setR(parse());
    addEventListener("hashchange", h);
    return () => removeEventListener("hashchange", h);
  }, []);
  return r;
}

export function go(path: string, replace = false) {
  if (replace) location.replace(`#${path}`);
  else location.hash = path;
}
