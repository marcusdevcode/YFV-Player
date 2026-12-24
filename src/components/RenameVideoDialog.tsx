import { useState } from "react";
import { useT } from "../translate";
import ConfirmDialog from "./ConfirmDialog";

/** Ask for a new name of a playlist entry. The file itself keeps its name. */
export default function RenameVideoDialog(props: { title: string; onRename: (title: string) => void; onCancel: () => void }) {
  const [name, setName] = useState(props.title);
  const { t } = useT();
  const rename = () => {
    if (name.trim()) props.onRename(name);
  };

  return (
    <ConfirmDialog title={t("side.renameTitle")} confirmLabel={t("side.renameConfirm")} onCancel={props.onCancel} onConfirm={rename}>
      <input
        type="text"
        className="rename-input"
        aria-label={t("side.renameTitle")}
        value={name}
        autoFocus
        onFocus={(e) => e.target.select()}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) rename();
          if (e.key === "Escape") props.onCancel();
        }}
      />
      <p className="muted">{t("side.renameHint")}</p>
    </ConfirmDialog>
  );
}
