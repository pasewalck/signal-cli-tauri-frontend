# Signal CLI Frontend App

This is a desktop application developed using [Tauri v2](https://v2.tauri.app/). **It implements a stateful frontend for [Signal CLI](https://github.com/AsamK/signal-cli).** The interaction happens via the [Dockerized Signal Messenger REST API](https://github.com/bbernhard/signal-cli-rest-api), which implements a REST API for the Signal CLI console application.

**This software and the bundled software are not designed, authorized, supported, affiliated, maintained, or endorsed by Signal. This software is not currently actively maintained or updated. Use at your own risk.**

This software was created with OpenCode (DeepSeek V4.1 Flash). The UI uses icons from SVG Repo: [Software Mansion Curved Line Icons](https://www.svgrepo.com/collection/software-mansion-curved-line-icons/) and [Ant Design Icon Library](https://www.svgrepo.com/collection/ant-design-icon-library/).

## Design and Features

This software heavily relies on Signal CLI being mature, actively developed, and having support for multiple accounts. This is only a limited frontend for existing software. 

The design goal was to build a useful interface for interacting with Signal CLI (register accounts and see messages) while getting to know Tauri. I ended up adding more features along the way. This was not intended to be a full Signal client experience. However, there might actually be value in using this to manage chats on multiple Signal accounts simultaneously via a UI (nothing like that exists to my knowledge).

A short feature list:

1. Multiple accounts
2. Registering accounts as primary devices and linked devices
3. Sending and receiving messages, including displaying edits, reactions, and deletions from other users
4. Changing profile name and username
5. Downloading attachments
6. Adding linked devices
7. Setting disappearing-message timers (auto-deletion of messages)
8. Setting a Signal registration PIN during account registration

Some features that are **not** supported:

1. Editing or deleting your own messages
2. Recording or playing voice memos
3. Sending attachments
4. Sending reactions
5. Setting a profile picture
6. Deleting an account
7. Changing or removing the Signal registration PIN
8. Polls and other Signal features

This app uses [Tauri Store Plugin](https://v2.tauri.app/plugin/store/) for settings and [Tauri SQL Plugin](https://v2.tauri.app/plugin/sql/) for account data and state. These plugins don't implement any encryption, so local settings (including the API token), message history, and contact data are stored unencrypted at rest. On Unix-like systems, the app restricts its data directories and files to the current user (`0700`/`0600`), enables SQLite secure deletion, truncates the WAL after purges, and runs a single `VACUUM` at startup. Full-database encryption is not implemented.

## Usage

### Prerequisites

This app expects an instance of [Dockerized Signal Messenger REST API](https://github.com/bbernhard/signal-cli-rest-api) as a backend. That backend must be reachable from the machine running this app and operate in `json-rpc` mode. Choose one of the following backend setups. 

#### Bundled backend (Linux only)

Install the bundled example backend system-wide (requires root, Docker with Compose, and OpenSSL):

```bash
curl -fsSL https://raw.githubusercontent.com/pasewalck/signal-cli-tauri-frontend/main/scripts/install-backend.sh -o /tmp/install-backend.sh && sudo bash /tmp/install-backend.sh
```

Pass `--host HOST` and `--port PORT` to change the listening address and port (defaults: `127.0.0.1` and `8881`). The generated API token is hidden by default; pass `--show-token` to print it. To display it later, run:

```bash
sudo sed -n 's/^API_TOKEN=//p' /opt/signal-cli-hub/backend/.env
```

Enter the token and `http://127.0.0.1:<port>` in the app's API settings.

#### Server / custom setup

If you run your own custom backend instead:

- Run [Dockerized Signal Messenger REST API](https://github.com/bbernhard/signal-cli-rest-api) in `json-rpc` mode.
- Set `JSON_RPC_RECEIVE_MODE=manual` to avoid dropping messages received while disconnected. [More on that...](https://github.com/bbernhard/signal-cli-rest-api/issues/834)
- Make sure it is reachable from your machine, and have its API URL and token ready for first launch.

#### Things to note

- **Authorization warning:** When running without an authorization gateway, anybody/anything on your (local) network can access your Signal accounts.
- Using `--host` with the bundled backend on anything other than `127.0.0.1` exposes it beyond localhost.
- I strongly encourage using [Secure API Gateway Proxy for Signal CLI REST API](https://github.com/CodeShellDev/secured-signal-api/tree/main) or a similar authorization proxy. **Important note**: The default configuration blocks certain endpoints. Make sure to allow the endpoints listed under the [Endpoint Configuration](https://codeshelldev.github.io/secured-signal-api/docs/configuration/endpoints).

### Install

Download the latest build for your platform from the [Releases](https://github.com/pasewalck/signal-cli-tauri-frontend/releases) page and run it. Then configure a backend (see [Bundled backend](#bundled-backend)) or point the app at an existing Signal CLI REST API instance on first launch.

### First Launch

On first launch, or whenever no connection has been configured, the app opens the Signal API settings dialog. Enter:

- **API URL** — base URL of your Signal CLI REST API instance, for example `http://localhost:8880`. The app also connects to the matching WebSocket endpoint (`ws://` or `wss://`).
- **API token** — the Bearer token checked by your API gateway.