import { useStore } from "../../state/store";

export function Toast() {
  const t = useStore((s) => s.toast);
  if (!t) return null;
  return (
    <div className="toast" role="status">
      <b>{t.title}</b>
      {t.body && <span>{t.body}</span>}
      {t.actions && (
        <div className="bn">
          {t.actions.map((a, i) => (
            <button
              key={a.label}
              className={"btn sm " + (i ? "ghost" : "primary")}
              type="button"
              onClick={a.run}
            >
              {a.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
