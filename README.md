# FocusNet

A student-focused study and mindful-browsing frontend prototype. All data is sample data stored in browser local storage; there is no connected FastAPI backend or Chrome extension, and website rules do not block real sites.

## Run locally

Requires Node.js 18 or newer. From this folder, run:

```powershell
npm start
```

Open [http://127.0.0.1:4173](http://127.0.0.1:4173). The app uses native browser JavaScript and has no package install step.

## Project layout

- `src/data.js` contains navigation, sample analytics, recommendations, and initial mock state.
- `src/store.js` manages persistent local UI state and study-session timing.
- `src/main.js` renders screens and handles interactions.
- `src/styles.css` contains the responsive design and shared component styles.
- `server.js` serves the static app locally.

The mock state and screen data are kept separate to make a later API or extension integration straightforward.
