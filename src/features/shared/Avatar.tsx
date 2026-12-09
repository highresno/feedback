import { initials } from "../../lib/format";

/** Project icon tile: a Tabler icon, or the initials when no icon is picked. */
export function Avatar({ name, icon }: { name: string; icon: string | null }) {
  return (
    <span className="av">
      {icon ? (
        <i className={"ti ti-" + icon} aria-hidden="true" />
      ) : (
        initials(name)
      )}
    </span>
  );
}
