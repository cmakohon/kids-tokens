# 🫙 Token Jar

A family token jar for the fridge.

Parents hand out tokens from their phones. Kids watch their jars fill up on an iPad stuck to the fridge, and see how close they are to the rewards they're saving for.

![The fridge display: three jars on a shelf, each with a list of rewards underneath](docs/fridge.jpg)

- **A jar for every kid**, each with tokens they picked: stars, dinosaurs, rockets, unicorns…
- **Live.** Tap +1 on your phone at the playground and a token plinks into the jar at home.
- **Rewards with progress bars.** "2 more for 🎮 extra game time!" Kids can tap a reward to save up for it.
- **A team jar** that fills when siblings earn a token *together*, for shared rewards like movie night.
- **Caught-being-good notes.** Add a few words to a token and they show up on the fridge.
- **Works alongside real jars.** The app remembers how many tokens still need dropping into the physical jar.
- **Kid-proof.** Looking and poking is free; giving and spending tokens needs the parent PIN.

Nothing about any particular family is built in. Your kids, rewards and rules all go in through a setup wizard.

## Start it in one minute

You need [Node.js](https://nodejs.org) 20 or newer. There is nothing to install after that.

```bash
git clone https://github.com/cmakohon/kids-tokens.git
cd kids-tokens
npm start
```

Open <http://localhost:5277> and the wizard walks you through the rest.

Just want a look first? `npm run demo` starts it with a made-up family and throws the data away afterwards.

## The two screens

| Address | Who it's for | What it does |
|---|---|---|
| `/` | Parents, on a phone | Give and take tokens, redeem rewards, undo mistakes |
| `/fridge` | Kids, on the fridge iPad | The jars, the rewards, and confetti |

<img src="docs/parent.jpg" alt="The parent page on a phone: a card per kid with +1, −1 and reward buttons" width="280">

## Use it from your phone and the fridge

Out of the box, Token Jar only answers on the computer it runs on. Pick one of these to reach it from other devices.

**With [Tailscale](https://tailscale.com)** (works from anywhere, and gives you https):

```bash
tailscale serve --bg 5277
```

It prints an address like `https://your-mac.your-tailnet.ts.net`. Use that on any device signed in to your tailnet, including the fridge iPad.

**On your home wifi only:**

```bash
npm start -- --lan
```

It prints an address like `http://192.168.1.20:5277`.

## Put it on the fridge

1. On the iPad, open the `/fridge` address in Safari.
2. Tap **Share → Add to Home Screen**, then open it from the home screen. Now it's full screen.
3. Tap the screen once to switch sounds on.
4. In **Settings → Display & Brightness → Auto-Lock**, choose **Never**, so the screen stays on.
5. Optional: turn on **Guided Access** (Settings → Accessibility) to lock the iPad to the jars.

Quiet hours (in Token Jar's settings) dim the screen and mute it overnight.

## Keep it running

On a Mac, this starts Token Jar at login and restarts it if it ever stops:

```bash
npm run service:install
```

Add `-- --lan` to the end if you're using home wifi rather than Tailscale. `npm run service:uninstall` undoes it.

One tip: don't keep the folder inside Documents, Desktop or Downloads. macOS guards those and a background service can't read them.

## Make it yours

Everything is in **Settings** (the ⚙️ on the parent page): kids, rewards, reasons, the team jar, quiet hours and the PIN.

Want a token theme that isn't there? Add a line to [`public/themes.js`](public/themes.js):

```js
{ id: 'pizza', name: 'Pizza', token: '🍕' },
```

## Your data

Everything lives in the `data/` folder next to the app, and never leaves your computer:

- `config.json`: your family, rewards and settings.
- `events.jsonl`: every token given, taken and spent, one per line.

Copy that folder to back it up. Delete it to start again from the wizard. It is ignored by git, so your family's details never end up in a commit.

## How safe is it?

The PIN is there to stop small people giving themselves tokens, not to stop burglars. Keep Token Jar on your tailnet or home wifi and don't put it on the open internet.

## Tinkering

```bash
npm test        # checks the token maths and the PIN wall
npm run demo    # a throwaway family to experiment with
```

There are no dependencies and no build step. The server is [`server.js`](server.js) plus [`lib/`](lib/), and the pages are plain HTML, CSS and JavaScript in [`public/`](public/).

Ideas for later: a mystery bonus spin, kids requesting a reward from the fridge, seasonal jar decorations, a weekly token report, and double-token days.

## Licence

[MIT](LICENSE). Use it, change it, share it.
