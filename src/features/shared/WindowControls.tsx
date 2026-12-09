// The app has no system title bar (decorations off), so it draws its own minimize, maximize and close.
import { api } from "../../api";
import { Icon } from "../../ui/Icon";
import { L } from "../../ui/labels";

export function WindowControls() {
  return (
    <div className="wctl">
      <button
        type="button"
        aria-label={L.window.minimize}
        title={L.window.minimize}
        onClick={api.window.minimize}
      >
        <Icon name="minus" size={16} />
      </button>
      <button
        type="button"
        aria-label={L.window.maximize}
        title={L.window.maximize}
        onClick={api.window.toggleMaximize}
      >
        <Icon name="square" size={13} />
      </button>
      <button
        type="button"
        className="close"
        aria-label={L.window.close}
        title={L.window.close}
        onClick={api.window.close}
      >
        <Icon name="x" size={16} />
      </button>
    </div>
  );
}
