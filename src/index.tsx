import { definePlugin, routerHook } from "@decky/api";
import { staticClasses } from "@decky/ui";
import { FaSyncAlt } from "react-icons/fa";
import { onExit } from "./api";
import { QuickAccessPanel, TerminalPage } from "./components";
import { PAGE_ROUTE } from "./utils/constants";
import { notifyExit } from "./utils/notifyExit";

export default definePlugin(() => {
  routerHook.addRoute(PAGE_ROUTE, TerminalPage, { exact: true });
  // Here rather than in the page, so runs left in the background are covered too.
  const offExit = onExit(notifyExit);

  return {
    name: "CachyOS Update",
    titleView: <div className={staticClasses.Title}>CachyOS Update</div>,
    content: <QuickAccessPanel />,
    icon: <FaSyncAlt />,
    onDismount() {
      offExit();
      routerHook.removeRoute(PAGE_ROUTE);
    },
  };
});
