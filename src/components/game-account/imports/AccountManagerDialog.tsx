import { Check, Radio, User } from "lucide-react";
import { useAccountImportHost } from "@/components/game-account/imports/AccountImportAction";
import { ImportIcon } from "@/components/shared/importExportIcons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/ui/responsive-dialog";
import { useI18n } from "@/i18n/I18nContext";
import { cn } from "@/lib/utils";
import { useWorkspaceStore } from "@/stores/useWorkspaceStore";

export function AccountManagerDialog({
  open,
  onOpenChange,
  onOpenContinuousSync,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onOpenContinuousSync: () => void;
}) {
  const { t } = useI18n();
  const profiles = useWorkspaceStore((state) => state.accountProfiles);
  const active = useWorkspaceStore((state) => state.activeAccountProfileId);
  const selectProfile = useWorkspaceStore(
    (state) => state.setActiveAccountProfile
  );
  const openImport = useAccountImportHost();

  return (
    <ResponsiveDialog open={open} onOpenChange={onOpenChange}>
      {open && (
        <ResponsiveDialogContent
          className="md:max-w-md"
          aria-describedby={undefined}
          closeLabel={t("common.close")}
        >
          <ResponsiveDialogHeader>
            <ResponsiveDialogTitle>
              {t("accountProfiles.title")}
            </ResponsiveDialogTitle>
          </ResponsiveDialogHeader>
          <div className="mt-4 space-y-2">
            {Object.entries(profiles).map(([id, account]) => (
              <button
                key={id}
                type="button"
                aria-pressed={active === id}
                className={cn(
                  "flex w-full items-center gap-3 rounded-lg border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  active === id
                    ? "border-primary bg-primary/5"
                    : "border-border hover:bg-muted"
                )}
                onClick={() => {
                  selectProfile(id);
                  onOpenChange(false);
                }}
              >
                <span className="shrink-0 rounded-full bg-primary/20 p-2 text-primary">
                  <User className="h-5 w-5" aria-hidden />
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate font-medium">
                    {account.nickname || t("continuous.defaultProfile")}
                  </span>
                  {account.uid && (
                    <span className="text-xs text-muted-foreground">
                      {account.uid}
                    </span>
                  )}
                </span>
                {active === id && (
                  <Badge className="bg-primary/20 text-primary">
                    <Check className="h-3 w-3" aria-hidden />
                    {t("accountProfiles.active")}
                  </Badge>
                )}
              </button>
            ))}
            <div className="space-y-2 pt-2">
              <Button
                type="button"
                className="h-12 w-full"
                onClick={() => {
                  onOpenChange(false);
                  openImport?.();
                }}
              >
                <ImportIcon className="h-4 w-4" aria-hidden />
                {t("accountProfiles.import")}
              </Button>
              <Button
                type="button"
                className="h-auto min-h-12 w-full gap-2 whitespace-normal bg-golden py-3 text-golden-foreground hover:bg-golden/90 focus-visible:ring-golden/50"
                onClick={() => {
                  onOpenChange(false);
                  onOpenContinuousSync();
                }}
              >
                <Radio className="h-4 w-4" aria-hidden />
                {t("continuous.enable")}
                <Badge className="bg-golden-foreground/10 text-golden-foreground">
                  {t("continuous.newBadge")}
                </Badge>
              </Button>
            </div>
          </div>
        </ResponsiveDialogContent>
      )}
    </ResponsiveDialog>
  );
}
