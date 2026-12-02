# Chess online relay

The chess page remains a static site and can continue to be hosted on GitHub Pages. The online mode uses this small Node.js WebSocket relay; rooms exist only in memory and disappear when the server restarts or a player disconnects.

## Run locally

```sh
npm install
npm start
```

For local testing, open the page with `?server=ws%3A%2F%2Flocalhost%3A3000`. In two browser windows, create a room in one, then join with its code in the other. Once both players are connected, each presses **I'm ready**; the game starts when both are ready.

## Deploy the relay

Deploy this repository as a Node.js web service on a host such as Render. The included `render.yaml` sets the start command and health check. The deployed relay URL is `wss://chess1-6kd8.onrender.com`, configured in the page so players do not need to enter it.

Optionally set `ALLOWED_ORIGINS` on the relay to a comma-separated list containing your exact GitHub Pages origin, such as `https://your-name.github.io`. It is an origin only, without the repository path.

The relay does not store accounts, moves, or rooms in a database. A room is limited to two players, expires after 30 minutes, and closes if a player disconnects; restarting or sleeping free hosting also ends active games.
