# Chess online relay

The chess page remains a static site and can continue to be hosted on GitHub Pages. The online mode uses this small Node.js WebSocket relay; rooms exist only in memory and disappear when the server restarts or a player disconnects.

## Run locally

```sh
npm install
npm start
```

In the game's **Online** settings, enter `ws://localhost:3000`. Open the page in two browser windows, create a room in one, then join with its code in the other.

## Deploy the relay

Deploy this repository as a Node.js web service on a host such as Render. The included `render.yaml` sets the start command and health check. After deployment, put the service URL in the game as a WebSocket URL, for example `wss://your-service.onrender.com`.

Optionally set `ALLOWED_ORIGINS` on the relay to a comma-separated list containing your exact GitHub Pages origin, such as `https://your-name.github.io`. It is an origin only, without the repository path.

The relay does not store accounts, moves, or rooms in a database. A room is limited to two players, expires after 30 minutes, and closes if a player disconnects; restarting or sleeping free hosting also ends active games.
