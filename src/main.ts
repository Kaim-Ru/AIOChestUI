// The entry point of this add-on.
import "./host/area";
import { registerChestUICommands } from "./commands";

registerChestUICommands();

// To use the ChestUI class in this add-on, import it from "./chestui", which connects it to the host:
//
// import { ItemStack, world } from "@minecraft/server";
// import { ChestUI } from "./chestui";
//
// world.afterEvents.itemUse.subscribe(({ source: player, itemStack }) => {
//   if (itemStack.typeId !== "minecraft:compass") return;
//
//   const ui = new ChestUI(["a   b   c"])
//     .title("Menu")
//     .item("a", new ItemStack("minecraft:diamond"), () => player.sendMessage("a"))
//     .item("b", new ItemStack("minecraft:emerald"), { label: "x64" })
//     .item("c", new ItemStack("minecraft:barrier"), () => ui.close(player));
//   ui.show(player);
// });
