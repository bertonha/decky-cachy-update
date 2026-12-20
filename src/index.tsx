import { definePlugin, routerHook } from "@decky/api";
import { staticClasses } from "@decky/ui";
import { FaSyncAlt } from "react-icons/fa";
import { QuickAccessPanel } from "./components/QuickAccessPanel";
import { TerminalPage } from "./components/TerminalPage";
import { PAGE_ROUTE } from "./utils/constants";

export default definePlugin(() => {
  routerHook.addRoute(PAGE_ROUTE, TerminalPage, { exact: true });

  return {
    name: "CachyOS Update",
    titleView: <div className={staticClasses.Title}>CachyOS Update</div>,
    content: <QuickAccessPanel />,
    icon: <FaSyncAlt />,
    onDismount() {
      routerHook.removeRoute(PAGE_ROUTE);
    },
  };
});
