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
It needs Minecraft 1.26.70 or later, with the Beta APIs experiment turned on in the world.

## Use from another add-on

Copy `chestui.js` and `chestui.d.ts` from the release into your add-on's `scripts` folder:

```js
import { ItemStack } from "@minecraft/server";
import { ChestUI } from "./chestui.js";

// One layout is used as it is.
new ChestUI(["a   b    "])
  .title("Shop")
  .item("a", new ItemStack("minecraft:diamond"), ({ player }) =>
    player.sendMessage("Diamond"),
  )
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

| Command                                     | What it does                                                                                          |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `/chestui:open <players> <json_or_id>`      | Opens a UI from JSON, or one you added by its ID                                                      |
| `/chestui:add <id> <json> [saved] [shared]` | Adds a UI under an ID; `saved` keeps the items players put in, and `shared` makes one UI for everyone |
| `/chestui:remove <id>`                      | Removes a UI, with the items in it                                                                    |
| `/chestui:close <players>`                  | Closes the UI of the players                                                                          |
| `/chestui:ids`                              | Lists the IDs of the saved UIs                                                                        |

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

| Key                  | Value                                                                                                                                                            |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `layout`             | 1-6 rows of 9 characters: a space is an empty slot, `_` an input slot, and any other character a key of `items`                                                  |
| `title`, `theme`     | The heading, and the background: `default`, `red`, `orange`, `yellow`, `lime`, `green`, `cyan`, `blue`, `purple`, `pink`, `brown` or [one you add](#add-a-theme) |
| `items`              | What each key shows: an item ID, or an object with the keys below                                                                                                |
| `onInput`, `onClose` | Commands to run when an input slot changes, and when the screen closes                                                                                           |
| `returnInputs`       | `false` keeps the items of the input slots from going back to the player                                                                                         |

An object in `items` needs `item` and can have `amount`, `name`, `lore`, `commands`, `close`, `label`, `labelAlign`, `labelOffset`, `labelShadow`, `tooltip`, `hideWhilePressed`, `buttonSize`, `disabled` and `sound`.
With `"input": true`, it is an input slot that starts with the item.

Commands can use `{player}`, `{key}` and `{slot}`; `onInput` also has `{item}` and `{amount}`, and `onClose` has `{player}` and `{reason}`.

## Add a theme

A theme is a background from your own resource pack.

1. Draw a PNG for each number of rows you use.
   The easiest start is a copy of `default_1.png` to `default_6.png` in [RP/textures/ui/chestui](RP/textures/ui/chestui).
2. Put this in `ui/chestui_theme.json` of your resource pack. The path and the file name must stay the same.

   ```json
   {
     "namespace": "chestui_theme",
     "bg": {
       "modifications": [
         {
           "array_name": "controls",
           "operation": "insert_back",
           "value": {
             "ocean@chestui_theme.theme": {
               "$chestui_theme_name": "ocean",
               "$chestui_theme_tex_3": "textures/ui/ocean_3"
             }
           }
         }
       ]
     }
   }
   ```

   For more themes, add one such object to `modifications` for each.

3. Add your resource pack to the world, above the one of All-in-One ChestUI.
4. Use it with `.theme("ocean")`, or `'theme':'ocean'` in a command.

[AIOChestUI-Examples](https://github.com/Kaim-Ru/AIOChestUI-Examples/blob/main/RP/ui/chestui_theme.json) has themes made this way.

### Properties of a theme

Only `$chestui_theme_name` is required.

| Property                                         | Default                 | What it does                                                                              |
| ------------------------------------------------ | ----------------------- | ----------------------------------------------------------------------------------------- |
| `$chestui_theme_name`                            |                         | The name to use the theme by: 1-16 lowercase letters or digits, without `rcht`            |
| `$chestui_theme_tex_1` to `$chestui_theme_tex_6` | The default background  | The texture for 1 to 6 rows, without `.png`                                               |
| `$chestui_theme_title_color`                     | `[0.3, 0.3, 0.3]`       | The color of the title, as red, green and blue from 0 to 1                                |
| `$chestui_theme_inventory_color`                 | `[0.3, 0.3, 0.3]`       | The color of "Inventory"                                                                  |
| `$chestui_theme_close_color`                     | `[0.275, 0.271, 0.275]` | The color of the × of the close button                                                    |
| `$chestui_theme_show_title`                      | `true`                  | `false` hides the title                                                                   |
| `$chestui_theme_show_inventory`                  | `true`                  | `false` hides "Inventory"                                                                 |
| `$chestui_theme_frames`                          | `1`                     | The number of frames of an [animated theme](#animate-a-theme)                             |
| `$chestui_theme_fps`                             | `8`                     | How many frames show in a second                                                          |
| `$chestui_slot_<n>_x`, `$chestui_slot_<n>_y`     | Its usual place         | Where the top left of [slot `<n>`](#move-slots) is, in pixels from the texture's top left |

### Size of the textures

A texture is the dialog with 64px around it, where you can draw outside the dialog. Keep the dialog itself opaque, as the default background is behind it.

| Part          | Place from the top left, in pixels            |
| ------------- | --------------------------------------------- |
| Whole texture | 304 wide, 240 + 18 × rows high                |
| Dialog        | From (64, 64), 176 wide, 112 + 18 × rows high |
| Slots         | From (71, 85), each 18 × 18 with its frame    |
| Inventory     | From (71, 96 + 18 × rows), 3 rows of 9 slots  |
| Hotbar        | From (71, 153 + 18 × rows), 9 slots           |

### Move slots

Slots count from 0, left to right and then down. Each one is placed by its top left, in pixels from the top left of the texture, like the table above.
This puts slot 10 at (93, 91), 4px to the right of its usual place and 12px up:

```json
"$chestui_slot_10_x": 93,
"$chestui_slot_10_y": 91
```

Write only the slots to move, in whole numbers from -1000 to 7999; they can also go outside the dialog.
Slot n is usually at (71 + 18 × (n mod 9), 85 + 18 × ⌊n / 9⌋).
Only the item and its clickable area move. The frame around it is part of the texture, so draw it at the new place.
The numbers apply to every number of rows.

### Animate a theme

Stack the frames from top to bottom in one texture, and set how many there are. They play in a loop.

```json
"$chestui_theme_tex_3": "textures/ui/ocean_3",
"$chestui_theme_frames": 8,
"$chestui_theme_fps": 6
```

Each frame has the size above, so 8 frames for 3 rows are 304 × 2352px. The width must be exactly 304px.
Every texture the theme sets needs the same number of frames.

### Draw a pressed button

An item with `hideWhilePressed` or `buttonSize` hides until the player lets go of the button.
Draw the pressed button in the texture behind it, and it looks pressed for as long as it is held.

```js
ui.theme("ocean").item(
  "a",
  new ItemStack("my:button"),
  { hideWhilePressed: true },
  onPress,
);
```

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
