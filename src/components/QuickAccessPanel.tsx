import { ButtonItem, Navigation, PanelSection, PanelSectionRow } from "@decky/ui";
import type { FC } from "react";
import { requestAutoRun } from "../utils/autoRun";
import { PAGE_ROUTE } from "../utils/constants";

const openFullScreen = () => {
  requestAutoRun();
  Navigation.Navigate(PAGE_ROUTE);
  Navigation.CloseSideMenus();
};

export const QuickAccessPanel: FC = () => (
  <PanelSection>
    <PanelSectionRow>
      <ButtonItem layout="below" onClick={openFullScreen}>
        Run update
      </ButtonItem>
    </PanelSectionRow>
  </PanelSection>
);
