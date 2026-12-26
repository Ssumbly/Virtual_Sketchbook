# Plan

1. **Image pipeline** (first version done): find the page, flatten it, remove the paper, crop.
2. **3D sketchbook** (first version done): pages that bend as they turn; arrow keys, click and swipe.
3. **Connect them** (in progress: upload, Crop, Cleanup and the first four Adjust settings work): upload, edit, then see the drawing in the book, all running locally.
   The editor works like iOS Photos: live preview on the page's paper, hold to see the original,
   undo, reset, and settings saved so every edit can be changed later. Three tabs:
   - **Adjust**: exposure, contrast, saturation and warmth (done); then brightness, highlights,
     shadows, black point, vibrance, tint, sharpness and Auto.
   - **Crop**: drag the corners, rotate, straighten. Opens first when the pipeline returns
     `page_not_found` or `check_corners`, such as for pages that run off the photo.
   - **Cleanup** (done): paper-removal strength, keep the whole sheet, and an **eraser brush** for
     fingers, their shadows, smudges and specks. Adjustable size, a restore brush to paint
     areas back, and undo. Strokes are saved separately, never burned into the original.
   The **Style** menu picks the cover: black Moleskine, brown leather or maroon leather.
4. **Save and organize**: accounts, private storage, saved edits, arranging pages.
5. **Launch**: public demo book, mobile support, upload limits, deployment.

Later: one-tap presets (Pencil, Ink, Marker, Paint) and copying edits between drawings.

Defaults: one drawing per page, both sides of each sheet, portrait book, cream paper,
one private sketchbook per user.
