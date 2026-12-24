# Float Bridge — SillyTavern extension

This extension is the local-side connector for Float. It initiates all requests; Float never attempts to access the local SillyTavern filesystem.

## Install

Copy this folder into:

`SillyTavern/data/<user>/extensions/float-bridge`

Restart or reload SillyTavern, then enable **Float Bridge** in the Extensions panel.

## Pair

1. In Float, open Settings → SillyTavern Connection.
2. Generate a one-time pairing code.
3. Enter the code in the Float Bridge extension panel in SillyTavern.
4. Press **Pair Float**.
5. Press **Sync Characters** to send the currently loaded character list.

## Current scope

The first connector build reads the current SillyTavern character list and sends each full character object as `rawPayload`, alongside a small normalized preview. Unknown source fields are preserved.

World Info, regex scripts, variables, chat history, asset transfer, incremental change detection, and the Float-side import UI are reserved by the protocol and will be implemented in subsequent stages. They are not claimed as supported in this first connector build.

The access token is stored in SillyTavern extension settings. Revoke it by clearing the connector setting or using the Float-side connection management once that screen is available.
