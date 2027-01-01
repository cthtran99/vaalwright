# Vaalwright

Vaalwright is a Windows companion for Path of Exile 2. Price-check an item in game, send it to the crafting planner, and compare buying the finished item with improving a partial item or starting from a base.

The planner protects required modifiers by default. It shows the lowest expected cost among its evaluated, supported crafting policies, including materials, failed attempts and replacement items. Each step identifies the remaining RNG. You still buy the items and apply the currency yourself.

## Download

Get the Windows x64 ZIP from [Releases](https://github.com/cthtran99/vaalwright/releases). Extract the whole ZIP, then run `Vaalwright.exe`. Keep the extracted files together. You do not need Node.js to use the downloaded app.

This is an early release. The Windows build is unsigned; each release includes SHA-256 checksums. Windows is the tested desktop platform.

## Use it in game

Run Path of Exile 2 in English, open Vaalwright, and choose your trade league.

| Default shortcut | Action |
| --- | --- |
| Ctrl+D | Open the compact price check for the item under your cursor |
| Ctrl+Alt+X | Copy the item into the crafting planner |
| F5 | Send `/hideout` while the game is focused |
| Shift+Space | Open the overlay and preferences |

You can change the price-check shortcut and chat commands in preferences. Existing users keep their saved settings.

In the compact price check, choose **Plan crafting** to send that same item to the workshop. Set the modifiers, tiers and numerical rolls you need, then choose **Find lowest cost**. Copy the actual item again after a different crafting outcome so the continuation matches what you have.

The shortcuts use copyable item tooltips. Items in the in-game market work when the tooltip supports copying. You can also paste advanced item text copied with Ctrl+Alt+C. The app does not read game memory or apply crafting currency.

## Crafting comparisons

The supported search includes ordinary currency grades, essences and Perfect essence swaps, side-steering omens, safe removals and repairs, early fracture preparation, bought fractured bases, resistance changes, supported forging and desecration policies. Ring and amulet comparisons can include catalyst setups such as the 40% quality cap from Essence of the Breach. A method is considered only when the base, item state, modifier data, requirements and available prices support it.

**Protect required mods** keeps an achieved required modifier through every modeled action. It does not make the finish certain: a failed addition can block the remaining craft, a wrong fracture can require a replacement, and Sanctification can lock an item. The total accounts for modeled failures and replacements. Preview and retry policies still have random spending. **Guaranteed finish only** excludes finishes with remaining RNG.

The guide shows one recommended continuation. Other successful outcomes can call for a different next step. Re-copy the item before continuing after an unexpected result.

## Prices, probabilities and limits

Equipment quotes come from trade listings. Currency and material values use a poe.ninja-derived overview feed. These are asking prices, not completed sales. The comparison examines fetched listing samples; it cannot prove that no cheaper item exists elsewhere on the market.

Unknown or stale prices are not treated as free materials. Some probabilities are estimates. In particular, the supported normal-pool desecration model uses Craft of Exile's modeling approach; actual reveal weights remain unknown. Numerical rerolls, catalyst effects and Sanctification also have model assumptions. The app labels these estimates so you can decide whether to include them.

The app shares one trade request queue across its windows, follows server quota headers and cooldowns, combines identical pending requests and reuses valid cached quotes without changing their timestamps. Shift-click **Find lowest cost** to request a fresh scan. A forced fresh six-modifier glove comparison measured 46.6 seconds with every final item freshly calculated and no failed trade requests or retries. The 0.4.2 tests measured 22.1 seconds for a weapon, 33.3 seconds for a ring and 28.6 seconds for a helmet, each with six required modifiers. A different comparison can exceed a minute when the calculation or provider limits require it. Cached timings do not describe a fresh run. See [performance notes](docs/PERFORMANCE.md).

Expected totals exclude resale proceeds and the value of your time. A high expected cost can be legitimate for a difficult endgame item; it is not a guarantee of completion within that budget.

## Save crafts and import builds

Save a simulation as a bookmark tab and organize tabs into folders. Build imports accept **Mobalytics PoE 2 build links only**. An import creates a profile with the equipment for each build variant. Unsupported items or ambiguous modifiers remain marked for review; the planner does not silently drop required stats.

Bookmarks and settings stay on your PC. A normal downloaded build uses `%APPDATA%\Vaalwright`; `VAALWRIGHT_PROFILE` can select another folder. Your profile is not included in the release. See [privacy and network access](PRIVACY.md).

## Build from source

Install Node.js 22 or newer, npm and Git, then run:

```powershell
git clone https://github.com/cthtran99/vaalwright.git
cd vaalwright
npm run setup
npm run build
npm run package:win
```

The unpacked Windows app is written to `dist/win-unpacked/Vaalwright.exe`.

```powershell
npm test
```

Tests use fixed fixtures. They do not make purchases, apply currency or require your game account. Release builds are prepared explicitly; remote automatic replacement is disabled.

## Report a problem

Open an [issue](https://github.com/cthtran99/vaalwright/issues) with the item text, required modifiers, league and the step or total that looks wrong. Include whether probability estimates were enabled. Remove character names and other personal information before sharing screenshots or logs. Never include passwords, session cookies or tokens.

## Credits and license

The parser, overlay and parts of the trade integration derive from MIT-licensed [Exiled Exchange 2](https://github.com/Kvan7/Exiled-Exchange-2) and [Awakened PoE Trade](https://github.com/SnosMe/awakened-poe-trade). Vaalwright adds its own workshop, crafting planner, saved-build workflow and branding. Their copyright notices remain in [LICENSE](LICENSE) and [third-party notices](THIRD_PARTY_NOTICES.md).

Crafting and build data use PoE2DB, Craft of Exile, poe.ninja and Mobalytics. Path of Exile and its game assets belong to Grinding Gear Games. Vaalwright is an independent community project and is not endorsed by Grinding Gear Games or those services.
