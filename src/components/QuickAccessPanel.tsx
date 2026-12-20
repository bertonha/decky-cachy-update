import { ButtonItem, Navigation, PanelSection, PanelSectionRow } from "@decky/ui";
import type { FC } from "react";
import { startSession } from "../api";
import { safeAsync } from "../utils";
import { PAGE_ROUTE } from "../utils/constants";

const runUpdate = () => {
  // Started here rather than by the page, which only shows what the backend is doing.
  // If a run is already in progress this does nothing, and the page shows that one.
  void safeAsync(startSession, "QuickAccessPanel -> runUpdate");
  Navigation.Navigate(PAGE_ROUTE);
  Navigation.CloseSideMenus();
};

export const QuickAccessPanel: FC = () => (
  <PanelSection>
    <PanelSectionRow>
      <ButtonItem layout="below" onClick={runUpdate}>
        Run update
      </ButtonItem>
    </PanelSectionRow>
  </PanelSection>
);
