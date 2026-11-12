import { ScannerContinuousSync } from "@/components/game-account/imports/ScannerContinuousSync";
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/ui/responsive-dialog";
import { useI18n } from "@/i18n/I18nContext";

export function ScannerContinuousSyncDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useI18n();
  return (
    <ResponsiveDialog open={open} onOpenChange={onOpenChange}>
      {open && (
        <ResponsiveDialogContent
          className="md:max-w-md"
          closeLabel={t("common.close")}
        >
          <ResponsiveDialogHeader>
            <ResponsiveDialogTitle>
              {t("continuous.enable")}
            </ResponsiveDialogTitle>
            <ResponsiveDialogDescription>GGScanner</ResponsiveDialogDescription>
          </ResponsiveDialogHeader>
          <div className="mt-4">
            <ScannerContinuousSync />
          </div>
        </ResponsiveDialogContent>
      )}
    </ResponsiveDialog>
  );
}
