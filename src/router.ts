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
    // 第一次渲染到「訂閱」之間 hash 可能已經變了（例如剛載入就被導向）：補同步一次，內容相同就不重繪
    setR((prev) => {
      const n = parse();
      return n.path === prev.path && n.query.toString() === prev.query.toString() ? prev : n;
    });
    return () => removeEventListener("hashchange", h);
  }, []);
  return r;
}

export function go(path: string, replace = false) {
  if (replace) location.replace(`#${path}`);
  else location.hash = path;
}
