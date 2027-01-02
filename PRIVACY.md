# Privacy and network access

Vaalwright stores its settings, bookmarks, imported build profiles and short-lived comparison cache on your PC. A normal Windows release uses `%APPDATA%\Vaalwright`. `VAALWRIGHT_PROFILE` selects a different folder. Older local launchers may also set `TEMBRUNE_PROFILE` or `EXILE_WORKBENCH_PROFILE`; these remain compatible.

The app also saves a trade cooldown deadline locally, so restarting it does not send another request during a server timeout. That file contains only a format version and a timestamp, without account, item, cookie or request data.

Price searches send the item filters and selected league to Path of Exile's trade service. The desktop session handles trade sign-in. The app also loads trade reference data and currency/material overviews. The current overview integration uses a poe.ninja-derived feed provided through `api.exiledexchange2.dev`; other supported price information can use poe.ninja and poeprices.info. Importing a build fetches the Mobalytics link you supplied. Game icons and external links may load content from their source services.

Bookmarks and the comparison cache are not uploaded as a shared library. Query filters necessarily describe the item you are checking. The service providers can receive normal connection and request information. This app does not make their privacy policies or retention rules.

The in-game shortcuts use the clipboard to copy item text and send configured chat commands. The app does not read game memory or craft items for you. Purchases and currency use remain under your control.

Public source and Windows downloads exclude the developer's profile, account data, cookies, local reports, private build bookmarks and machine paths. Keep your own profile and logs private when reporting problems. Never paste session cookies or tokens into an issue.

Each installation uses its own local PoE sign-in and settings. No maintainer PoE account, session cookie, character profile or saved build library is configured in the public repository or Windows package. The repository is owned by its GitHub account; this does not provide an app connection to that owner's PoE account. Regression fixtures use anonymous identifiers and example links.
