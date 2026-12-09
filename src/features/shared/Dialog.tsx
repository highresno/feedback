import type { ReactNode } from "react";
import { closeDialog } from "../../state/actions";

/** Scrim plus dialog box. Clicking the scrim closes it unless `sticky`. */
export function Dialog({
  label,
  wide,
  sticky,
  children,
  onSubmit,
  style,
}: {
  label: string;
  wide?: boolean;
  sticky?: boolean;
  children: ReactNode;
  onSubmit?: () => void;
  style?: React.CSSProperties;
}) {
  const cls = "dlg" + (wide ? " wide" : "");
  return (
    <div
      className="scrim"
      onMouseDown={(e) =>
        e.target === e.currentTarget && !sticky && closeDialog()
      }
    >
      {onSubmit ? (
        <form
          className={cls}
          role="dialog"
          aria-modal="true"
          aria-label={label}
          style={style}
          onSubmit={(e) => {
            e.preventDefault();
            onSubmit();
          }}
        >
          {children}
        </form>
      ) : (
        <div
          className={cls}
          role="dialog"
          aria-modal="true"
          aria-label={label}
          style={style}
        >
          {children}
        </div>
      )}
    </div>
  );
}
