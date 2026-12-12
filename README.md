<p align="center">
  <img src="./.github/icon.png" width="128" alt="icon">
</p>

<h1 align="center">All-in-One ChestUI</h1>

<p align="center">
  A general-purpose ChestUI for Minecraft Bedrock that you can run from the Script API or commands.
</p>

<p align="center">
  <img src="./.github/example_shop.png" height="240" alt="Shop example">
  <img src="./.github/example_bag.png" height="240" alt="Saved Bag example">
  <img src="./.github/example_pages.png" height="240" alt="Pages example">
</p>

## Install

Download `AIOChestUI_v*.mcaddon` from [Releases](../../releases) and open it, then add both packs to your world.

## Use from another add-on

Copy `chestui.js` and `chestui.d.ts` from the release into your add-on's `scripts` folder:

```js
import { ItemStack } from "@minecraft/server";
import { ChestUI } from "./chestui.js";

// One layout is used as it is.
new ChestUI(["a   b    "])
  .title("Shop")
  .item("a", new ItemStack("minecraft:diamond"), ({ player }) => player.sendMessage("Diamond"))
  .item("b", new ItemStack("minecraft:emerald"))
  .onClick(({ player, key }) => player.sendMessage(`Clicked ${key}`))
  .show(player);

// Named layouts: choose one with layout() before show().
const pages = new ChestUI({ main: ["a       >"], more: ["<   c    "] });
pages
  .layout("main")
  .item(">", new ItemStack("minecraft:arrow"), () => pages.layout("more"))
  .item("<", new ItemStack("minecraft:arrow"), () => pages.layout("main"))
  .show(player);
```

Keys and layout names are checked by type: `item("z")` and `layout("mroe")` are errors when the layouts do not have them.

A ChestUI is removed once its last viewer closes it, with whatever its input slots hold; return those items in `onClose`.
Pass `{ id: "...", saved: true }` as the second argument to keep it, and its items, until `dispose()`.
After a restart, a ChestUI with the same ID takes the kept one over: its input slots keep their items, and whatever your script does not set stays as it was.

## Commands

- `/chestui:open <players> <json_or_id>`
- `/chestui:add <id> <json> [saved] [shared]`
- `/chestui:remove <id>`

## Develop

```sh
npm ci
npm run build   # or: npm run watch
```

link `BP` and `RP` into `development_behavior_packs` and `development_resource_packs`.

## Release

Set the same version in `package.json`, `BP/manifest.json` and `RP/manifest.json`, then push a tag such as `v0.1.0`.
GitHub Actions builds the packs and attaches the `.mcaddon`, both `.mcpack` files and `chestui.js` to the release.

## License

MIT
