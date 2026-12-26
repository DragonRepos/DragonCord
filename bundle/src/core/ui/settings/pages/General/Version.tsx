import { findAssetId } from "@lib/api/assets";
import { clipboard } from "@metro/common";
import { TableRow, TableRowTrailingText } from "@metro/common/components";
import { showToast } from "@ui/toasts";
import { ReactElement } from "react";

interface VersionProps {
    label: string;
    version: string;
    icon: string | ReactElement;
}

export default function Version({ label, version, icon }: VersionProps) {
    return (
        <TableRow
            label={label}
            trailing={<TableRowTrailingText text={version} />}
            icon={typeof icon === "string" ? <TableRow.Icon source={findAssetId(icon)} /> : icon}
            onPress={() => {
                clipboard.setString(`${label} - ${version}`);
                showToast.showCopyToClipboard();
            }}
        />
    );
}
