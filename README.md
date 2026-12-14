<p align="center">
  <img src="./.github/icon.png" width="128" alt="icon">
</p>

<h1 align="center">All-in-One ChestUI</h1>

<p align="center">
  A general-purpose ChestUI for Minecraft Bedrock that you can run from the Script API or commands.
</p>

<p align="center">
  <img src="./.github/example_wheel.png" height="240" alt="Wheel example">
  <img src="./.github/example_shop.png" height="240" alt="Shop example">
  <br>
  <img src="./.github/example_bag.png" height="240" alt="Saved Bag example">
  <img src="./.github/example_pages.png" height="240" alt="Pages example">
</p>

<p align="center">
  These come from <a href="https://github.com/Kaim-Ru/AIOChestUI-Examples">AIOChestUI-Examples</a>, which has the code of each one.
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

| Command | What it does |
| --- | --- |
| `/chestui:open <players> <json_or_id>` | Opens a UI from JSON, or one you added by its ID |
| `/chestui:add <id> <json> [saved] [shared]` | Adds a UI under an ID; `saved` keeps the items players put in, and `shared` makes one UI for everyone |
| `/chestui:remove <id>` | Removes a UI, with the items in it |
| `/chestui:close <players>` | Closes the UI of the players |
| `/chestui:ids` | Lists the IDs of the saved UIs |

Write the JSON between `"`, with `'` inside it. Each block below is one command to paste into the chat.

### Menu

Each button runs its commands as the player who clicks it.

```
/chestui:open @s "{'title':'Warp','layout':['  a   b  '],'items':{'a':{'item':'minecraft:grass_block','name':'§aSpawn','commands':['tp @s 0 100 0'],'close':true},'b':{'item':'minecraft:netherrack','name':'§cArena','lore':['PvP'],'commands':['tp @s 500 100 500'],'close':true}}}"
```

### Shop

Sells a diamond for 5 emeralds.

```
/chestui:open @s "{'title':'Shop','theme':'green','layout':['    d    '],'items':{'d':{'item':'minecraft:diamond','lore':['5 emeralds'],'commands':['execute if entity @s[hasitem={item=emerald,quantity=5..}] run give @s diamond','execute if entity @s[hasitem={item=emerald,quantity=5..}] run clear @s emerald 0 5']}}}"
```

### Pages

Add each page, and let the buttons open the others.
With the same title, theme and number of rows on every page, the screen changes without closing.

```
/chestui:add page1 "{'title':'Pages','layout':['a       >'],'items':{'a':'minecraft:diamond','>':{'item':'minecraft:arrow','name':'Next','commands':['chestui:open @s page2']}}}"
```

```
/chestui:add page2 "{'title':'Pages','layout':['<       b'],'items':{'b':'minecraft:emerald','<':{'item':'minecraft:arrow','name':'Back','commands':['chestui:open @s page1']}}}"
```

```
/chestui:open @s page1
```

### Backpack and shared chest

`_` is a slot that players can put items into. With `saved`, every player gets their own backpack, which keeps its items after a restart.

```
/chestui:add backpack "{'title':'Backpack','layout':['_________','_________','_________']}" true
```

```
/chestui:open @s backpack
```

With `shared` too, everyone looks into the same chest.

```
/chestui:add teamchest "{'title':'Team Chest','theme':'blue','layout':['_________','_________','_________']}" true true
```

```
/chestui:open @a teamchest
```

### Trash can

Items left in the slots go back to the player on closing, unless `returnInputs` is `false`.

```
/chestui:open @s "{'title':'Trash','theme':'red','layout':['_________'],'returnInputs':false}"
```

### What the JSON can have

| Key | Value |
| --- | --- |
| `layout` | 1-6 rows of 9 characters: a space is an empty slot, `_` an input slot, and any other character a key of `items` |
| `title`, `theme` | The heading, and the background: `default`, `red`, `orange`, `yellow`, `lime`, `green`, `cyan`, `blue`, `purple`, `pink` or `brown` |
| `items` | What each key shows: an item ID, or an object with the keys below |
| `onInput`, `onClose` | Commands to run when an input slot changes, and when the screen closes |
| `returnInputs` | `false` keeps the items of the input slots from going back to the player |

An object in `items` needs `item` and can have `amount`, `name`, `lore`, `commands`, `close`, `label`, `labelOffset`, `labelShadow`, `tooltip`, `hideWhilePressed`, `buttonSize`, `disabled` and `sound`.
With `"input": true`, it is an input slot that starts with the item.

Commands can use `{player}`, `{key}` and `{slot}`; `onInput` also has `{item}` and `{amount}`, and `onClose` has `{player}` and `{reason}`.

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
