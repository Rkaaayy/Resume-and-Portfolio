# Portfolio website

A hybrid: the live site's structure with liquid glass controls and project cards. This is the live site: every push to `main` builds and deploys it (`.github/workflows/deploy.yml`).

    npm install
    npm run dev       # local preview with live reload
    npm run build     # output in dist/

- `src/site/page.html` holds the page text (started from live commit 8724472). `site.css` is that commit's stylesheet;
  `src/styles.css` holds the changes on top of it.
- `site-files/` holds that commit's `app.js` and `portrait.js`; the portrait has an added detail setting.
  `src/App.tsx` places the glass controls, which drive the original script.
- The Ask engine, knowledge base, portrait data and public CV are copied from `../cv-website`
  by `scripts/sync-content.mjs`. Edit them there.
- Glass components in `src/components/liquid-glass` are from github.com/bilalgursen/liquid-glass (MIT), unmodified.
