import { T, useGT } from "gt-react";
import { lazy, Suspense, useRef, useState } from "react";

import type { SidebarPointerSensor } from "../Sidebar.pointer";
import { localSidebarRowLayoutSetAt } from "../../hooks/useDefaultTheme";
import { updateClientSettings, useClientSettings } from "../../hooks/useSettings";
import {
  DEFAULT_SIDEBAR_ROW_LAYOUT,
  type SidebarRowLayout,
  isDefaultSidebarRowLayout,
  resolveSidebarRowLayout,
  storedSidebarRowLayout,
} from "../sidebar/sidebarRowLayout";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
  DialogTrigger,
} from "../ui/dialog";
import { Skeleton } from "../ui/skeleton";
import { SettingResetButton, SettingsRow } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";

const LazySidebarRowLayoutEditor = lazy(() =>
  import("./SidebarRowLayoutEditor").then((module) => ({
    default: module.SidebarRowLayoutEditor,
  })),
);

function saveLayout(layout: SidebarRowLayout) {
  updateClientSettings({
    sidebarRowLayout: storedSidebarRowLayout(layout),
    sidebarRowLayoutSetAt: localSidebarRowLayoutSetAt(),
  });
}

export function SidebarRowLayoutRow() {
  const gt = useGT();
  const searchableSetting = useSearchableSetting();
  const isDefault = isDefaultSidebarRowLayout(
    resolveSidebarRowLayout(useClientSettings((settings) => settings.sidebarRowLayout)),
  );
  const reset = () => saveLayout(DEFAULT_SIDEBAR_ROW_LAYOUT);
  const doneRef = useRef<HTMLButtonElement>(null);
  const sensorRef = useRef<SidebarPointerSensor | null>(null);
  const [hasOpened, setHasOpened] = useState(false);
  return (
    <SettingsRow
      {...searchableSetting("sidebar-row-layout")}
      description={gt`Choose what sidebar thread cards show, and where.`}
      resetAction={
        isDefault ? null : (
          <SettingResetButton
            ariaLabel={gt`Reset sidebar thread rows to default`}
            onClick={reset}
          />
        )
      }
      control={
        <Dialog
          onOpenChange={(open) => {
            if (open) setHasOpened(true);
            // The editor stays mounted during the exit transition.
            if (!open) sensorRef.current?.cancel();
          }}
        >
          <DialogTrigger
            render={<Button type="button" variant="outline" size="sm" className="w-full sm:w-40" />}
          >
            <T>Customize</T>
          </DialogTrigger>
          <DialogPopup className="max-w-3xl">
            <DialogHeader>
              <DialogTitle>
                <T>Sidebar thread rows</T>
              </DialogTitle>
              <DialogDescription>
                <T>Choose what each thread row shows, and where.</T>
              </DialogDescription>
            </DialogHeader>
            <DialogPanel>
              {hasOpened ? (
                <Suspense fallback={<Skeleton shape="card" className="h-96" />}>
                  <LazySidebarRowLayoutEditor sensorRef={sensorRef} />
                </Suspense>
              ) : null}
            </DialogPanel>
            <DialogFooter variant="bare">
              <Button
                type="button"
                variant="ghost"
                disabled={isDefault}
                onClick={() => {
                  reset();
                  // Reset disables itself, which would drop focus out of the dialog.
                  doneRef.current?.focus();
                }}
              >
                <T>Reset</T>
              </Button>
              <DialogClose render={<Button ref={doneRef} type="button" />}>
                <T>Done</T>
              </DialogClose>
            </DialogFooter>
          </DialogPopup>
        </Dialog>
      }
    />
  );
}
