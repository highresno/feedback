// Search notes in the open project (Ctrl+Space).
import { Icon } from "../../ui/Icon";
import { L } from "../../ui/labels";
import { setState, useStore } from "../../state/store";

export const SEARCH_ID = "srch";

export function SearchBox() {
  const q = useStore((s) => s.query);
  return (
    <label className="search">
      <Icon name="search" size={14} />
      <input
        id={SEARCH_ID}
        type="search"
        placeholder={L.search.placeholder}
        aria-label={L.search.placeholder}
        autoComplete="off"
        value={q}
        onChange={(e) => setState({ query: e.target.value })}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            setState({ query: "" });
            e.currentTarget.blur();
          }
        }}
      />
      <kbd>{L.search.key}</kbd>
    </label>
  );
}
