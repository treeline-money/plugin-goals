import type { Plugin, PluginContext, PluginSDK, PluginMigration } from "@treeline-money/plugin-sdk";
import GoalsView from "./GoalsView.svelte";
import { mount, unmount } from "svelte";
import createGoals from "../migrations/001_create_goals_table.sql?raw";
import addImageUrl from "../migrations/002_add_image_url.sql?raw";
import addCurrency from "../migrations/003_add_currency.sql?raw";

// The same files that Treeline runs for `tl` and AIs. Both remember in the same table what has run.
const migrations: PluginMigration[] = [
  { version: 1, name: "create_goals_table", up: createGoals },
  { version: 2, name: "add_image_url", up: addImageUrl },
  // Empty as long as there's only one: then it's the one that everything has.
  { version: 3, name: "add_currency", up: addCurrency },
];

export const plugin: Plugin = {
  manifest: {
    id: "goals",
    name: "Savings Goals",
    version: "0.1.0",
    description:
      "Track savings goals like emergency funds, house down payments, and more",
    author: "Treeline",
    permissions: {
      read: ["accounts", "sys_balance_snapshots"],
      schemaName: "plugin_goals",
    },
  },

  migrations,

  activate(context: PluginContext) {
    // Register the main view
    context.registerView({
      id: "goals",
      name: "Goals",
      icon: "target",
      mount: (target: HTMLElement, props: { sdk: PluginSDK }) => {
        const instance = mount(GoalsView, {
          target,
          props,
        });

        return () => {
          unmount(instance);
        };
      },
    });

    // Add to sidebar
    context.registerSidebarItem({
      sectionId: "main",
      id: "goals",
      label: "Goals",
      icon: "target",
      viewId: "goals",
    });

    // Register command for quick access
    context.registerCommand({
      id: "goals.open",
      name: "View Savings Goals",
      description: "Open the savings goals tracker",
      execute: () => {
        context.openView("goals");
      },
    });

    console.log("✓ Savings Goals plugin loaded");
  },

  deactivate() {
    console.log("Savings Goals plugin deactivated");
  },
};
