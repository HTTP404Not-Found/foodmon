import { useRef } from "preact/hooks";
import { AddFlow } from "./components/add/AddFlow";
import { CollectionScreen } from "./components/CollectionScreen";
import { Toaster } from "./components/common";
import { DetailScreen } from "./components/DetailScreen";
import { IconCamera, IconGrid, IconMap, IconPlus } from "./components/icons";
import { MapScreen } from "./components/MapScreen";
import { go, useRoute } from "./router";

type Tab = "map" | "collection";

export function App() {
  const route = useRoute();
  const root = route.segments[0] ?? "map";
  const lastTab = useRef<Tab>("map");
  if (root === "map" || root === "collection") lastTab.current = root;

  const showTab: Tab = root === "add" || root === "food" ? lastTab.current : root === "collection" ? "collection" : "map";
  const showNav = root === "map" || root === "collection";

  const closeAdd = () => go(`/${lastTab.current}`, true);

  return (
    <div class="app">
      {root === "food" ? (
        <DetailScreen id={route.segments[1] ?? ""} key={route.segments[1]} />
      ) : showTab === "collection" ? (
        <CollectionScreen />
      ) : (
        <MapScreen focusId={root === "map" ? (route.query.get("focus") ?? undefined) : undefined} />
      )}

      {root === "add" && <AddFlow onClose={closeAdd} />}

      {showNav && (
        <nav class="bottom-nav" aria-label="主要導覽">
          <button class={showTab === "map" ? "on" : ""} onClick={() => go("/map")} data-testid="nav-map" aria-current={showTab === "map"}>
            <IconMap />
            <span>地圖</span>
          </button>
          <button class="fab" onClick={() => go("/add")} aria-label="新增美食" data-testid="fab">
            {showTab === "collection" ? <IconPlus width={30} height={30} /> : <IconCamera width={28} height={28} />}
          </button>
          <button
            class={showTab === "collection" ? "on" : ""}
            onClick={() => go("/collection")}
            data-testid="nav-collection"
            aria-current={showTab === "collection"}
          >
            <IconGrid />
            <span>圖鑑</span>
          </button>
        </nav>
      )}

      <Toaster />
    </div>
  );
}
