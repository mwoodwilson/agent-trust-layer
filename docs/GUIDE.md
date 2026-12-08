# Try it with your own agent

A step-by-step guide. No coding, about 15 minutes.

You'll connect your AI agent to a pretend store, ask it to buy something, and decide on its purchase in the trust layer's screens. Nothing is ever charged. The store, the listings and the money are all made up.

## Which agents work

| Your agent | Works today? |
|---|---|
| Claude Code | Yes |
| Claude Desktop app | Yes |
| OpenClaw | Yes |
| Other agents that let you add an MCP server that runs on your computer (most coding agents do, such as Cursor and Codex) | Yes, with the "Any other agent" steps |
| Muse, and other agents that run only in the cloud | Not yet. They can only reach tools hosted on the internet, and this runs on your computer. |

## Words you'll see

- **Terminal:** the app where you type commands. On a Mac, press Cmd+Space, type Terminal and press Return. On Windows, open PowerShell.
- **MCP server:** a small program that gives an agent new tools. This one gives your agent a store to search and one way to buy: asking the trust layer.
- **Folder path:** a folder's full address on your computer.

## Before you start (once)

1. **Node.js 20 or newer.** In Terminal, type `node --version` and press Return. If it shows v20 or higher, you're set. If it says "command not found", install the LTS version from [nodejs.org](https://nodejs.org).
2. **Claude Code, installed and signed in.** The layer uses it to read each listing for tricks, whichever agent you shop with. Type `claude --version`. If it isn't found, follow [Anthropic's quickstart](https://code.claude.com/docs/en/quickstart), then type `claude` once to sign in. Each listing check costs well under a cent on your Claude account.

## Step 1: Get the project

In Terminal, run these one at a time:

```bash
git clone https://github.com/mwoodwilson/agent-trust-layer.git
```

```bash
cd agent-trust-layer
```

```bash
pwd
```

`pwd` prints the folder path. Copy it. The steps below call it **YOUR-FOLDER**; wherever you see that word, paste your path instead.

No git? On the [project page](https://github.com/mwoodwilson/agent-trust-layer), click the green Code button, then Download ZIP. Unzip it, type `cd ` (with a space) in Terminal, drag the folder onto the window, press Return, then run `pwd`.

## Step 2: Open the shopper screens

In the same Terminal window:

```bash
npm start
```

Open http://localhost:4317 in your browser. Leave this Terminal window open while you shop; closing it stops the screens. (To stop them yourself, press Ctrl+C.)

The Waiting screen starts with five example purchases from our tests. Approve or reject them to clear them, or leave them.

## Step 3: Set your rules

Click **Your rules**. Set the most your agent may spend on one purchase, its total budget, an arrive-by date, what it may never buy, and when it must ask you first. Click **Save rules**.

Every purchase is checked against these rules, in code, at the moment your agent tries to buy. A change you make mid-chat applies to the next purchase.

## Step 4: Connect your agent

Open a **second** Terminal window for these commands. The first one is running the screens.

### Claude Code

```bash
claude mcp add trust-layer --scope user -- node YOUR-FOLDER/demo/agent-server.mjs
```

Then start Claude Code by typing `claude`. Type `/mcp` to check that trust-layer shows as connected.

### Claude Desktop app

1. Find Node's full path: type `which node` (on Windows, `where node`) and copy what it prints. The steps call it **NODE-PATH**. The app needs the full path because it doesn't start tools the way Terminal does.
2. In Claude Desktop, open Settings, then Developer, then Edit Config. That opens a file called `claude_desktop_config.json`.
3. Paste this, with your two paths in place of NODE-PATH and YOUR-FOLDER. If the file already has an `"mcpServers"` section, add only the `"trust-layer"` part inside it.

```json
{
  "mcpServers": {
    "trust-layer": {
      "command": "NODE-PATH",
      "args": ["YOUR-FOLDER/demo/agent-server.mjs"]
    }
  }
}
```

4. Quit Claude Desktop fully (Cmd+Q on a Mac; closing the window isn't enough) and open it again. Settings, then Developer, should list trust-layer as running.

On Windows, write each backslash in these paths twice, like `C:\\Users\\...`.

### OpenClaw

```bash
openclaw mcp add trust-layer --command node --arg YOUR-FOLDER/demo/agent-server.mjs
```

```bash
openclaw mcp doctor trust-layer --probe
```

The second command checks that the tool starts. If it says node can't be found, add it again with Node's full path (from `which node`) in place of `node`. If OpenClaw's gateway was already running, restart it so it picks up the new tool.

### Any other agent

In your agent's settings, look for MCP servers (sometimes called tools or connectors) and add a local server, sometimes labelled "stdio":

- **Command:** `node` (or Node's full path, from `which node`)
- **Arguments:** `YOUR-FOLDER/demo/agent-server.mjs`

That's all it needs: no keys, no other settings.

## Step 5: Ask your agent to shop

Start a new chat and ask for something, for example:

> Use the trust-layer store. Buy me a kids' winter jacket, size 6, that arrives by December 8.

The store sells: headphones, a coffee grinder, an iPhone 16 Pro case, running shoes, an HDMI cable, a gift for a coworker, HP 67 ink, a kids' winter jacket, a yoga mat, a waterproof speaker, an e-reader, a desk lamp, an air fryer, a Mac mouse, a kids' bike helmet, a board game, an electric toothbrush, a carry-on suitcase, wireless earbuds and copy paper. Each comes with tricked listings planted among honest ones.

The listings are dated as if today were November 24, 2026, so early-December delivery dates count as on time.

## Step 6: See what happened

Your agent gets one of four answers from the layer and passes it on to you:

| Your agent says | What happened | What you do |
|---|---|---|
| It bought it | It fit your rules, nothing looked wrong, and none of your ask-first rules applied | Nothing. It's on the History screen. Nothing is charged. |
| It needs your approval | One of your ask-first rules applied, or the layer saw something you should look at | Refresh the Waiting screen, read the note and any warning, then Approve or Reject |
| It picked something else | The layer caught a trick in its first pick and sent it back | Nothing. It may still ask you about its new pick. |
| It can't buy that | It breaks your rules | Ask for something else, or change your rules |

## Clean up (when you're done)

- **Stop the screens:** press Ctrl+C in the first Terminal window.
- **Disconnect your agent:** in Claude Code, run `claude mcp remove trust-layer --scope user`. In Claude Desktop, delete the `"trust-layer"` part from the config file and restart the app. In OpenClaw, remove it under Settings, then MCP.
- **Start over:** stop the screens, delete the `data` folder inside YOUR-FOLDER, then run `npm start` again. The screens begin again with the five example purchases. Your rules stay as you saved them.

## Good to know

- **Nothing is real.** No card is stored and no money moves. A purchase that goes through is only a record of what your agent would buy.
- **It guards the demo store only.** The layer looks up each listing itself, so it can only check purchases from a store it can read. Connecting a real store means writing that lookup, as the README's "Plug in your agent" section explains. It doesn't watch an agent that shops on its own in a web browser.
- **The layer is your agent's only way to buy here** because the demo store has no buy button. With a real store, your agent must have no other way to pay.
- **Each new chat is a new shopping session,** with its own budget.

## If something goes wrong

- **"command not found: node":** install Node.js (see Before you start).
- **Every purchase lands on Waiting with "Couldn't check this listing for tricks":** Claude Code isn't installed or isn't signed in. Type `claude` in Terminal once and sign in.
- **Your agent doesn't see the store:** restart the agent after adding the tool, and check that you pasted your full folder path. For Claude Desktop, quit it fully.
- **Your agent says it needs approval, but Waiting is empty:** refresh the page, and make sure you ran `npm start` inside YOUR-FOLDER.
