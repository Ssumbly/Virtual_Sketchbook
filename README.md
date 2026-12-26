# Virtual Sketchbook

Photograph your drawings and flip through them in a 3D sketchbook.

- `web/`: the site (Next.js, TypeScript)
- `imaging/`: finds the page, flattens it and cuts out the artwork (Python, FastAPI, OpenCV)
- `samples/`: your own test photos (ignored by git)

## Imaging setup

```powershell
cd imaging
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements-dev.txt
```

From `imaging/`:

- Try your photos: `.venv\Scripts\python cli.py`, then look in `samples/output`
- Run the API: `.venv\Scripts\python -m uvicorn app.main:app --reload --port 8000`, docs at http://localhost:8000/docs
- Run the tests: `.venv\Scripts\python -m pytest`

## Site

```powershell
cd web
npm install
npm run dev
```

The imaging API must be running too (see above) to add drawings. The site looks for it at
http://127.0.0.1:8000; set `IMAGING_URL` to change that.

Open http://localhost:3000 and pick a sketchbook from the shelf. Turn pages with the arrow keys, a click or a swipe; Home and End jump to the covers.
Added drawings are kept in your browser (IndexedDB), on this device only, until accounts exist.
The demo pages are listed in `web/src/lib/drawings.ts`, with images in `web/public/drawings` (ignored by git).
`npm test` checks the page-turn and crop geometry.

See [PLAN.md](PLAN.md) for what comes next.
