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

const ui = new ChestUI()
  .title("Shop")
  .layout(["a        "])
  .item("a", new ItemStack("minecraft:diamond"))
  .onClick(({ player, key }) => player.sendMessage(`Clicked ${key}`));
ui.open(player);
```

## Commands

- `/chestui:open <players> <json_or_id>`
- `/chestui:add <id> <json> [saved] [shared]`
- `/chestui:remove <id>`

## Develop

```sh
npm ci
npm run build   # or: npm run watch
```

`BP` and `RP` are the packs; link them into `development_behavior_packs` and `development_resource_packs`.

## Release

Set the same version in `package.json`, `BP/manifest.json` and `RP/manifest.json`, then push a tag such as `v0.1.0`.
GitHub Actions builds the packs and attaches the `.mcaddon`, both `.mcpack` files and `chestui.js` to the release.

## License

MIT
