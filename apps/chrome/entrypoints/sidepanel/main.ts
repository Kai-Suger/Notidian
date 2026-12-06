import { createApp } from "vue";
import Workspace from "../../features/Workspace.vue";
import "../../features/theme.css";

createApp(Workspace, { surface: "sidepanel" }).mount("#app");
