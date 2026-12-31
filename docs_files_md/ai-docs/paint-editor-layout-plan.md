# Responsive paint editor implementation plan

## Resume here

| Field | Current handoff |
| --- | --- |
| Status | Steps 1–5 implemented. Step 6 partially verified in isolated Chrome. |
| Baseline | ARTWORLD_client at `3068f0fe` on 2026-12-31 |
| Next action | Step 6. Run signed-in checks for Animal Challenge and save/reopen, then device checks below. |
| Work in progress | Uncommitted changes to DrawingApp, StopMotionApp, ColorPicker, AppContainer, AdminMenu, paintLayout.js and tests/paint-layout.test.js. |
| Last verification | 65 Vitest tests passed. Chrome measured 13 viewports per mode. See log. |
| Blockers | No authenticated game or physical touch device used in the isolated browser checks. |

**On restart**, read this table, run `git status --short` and inspect the relevant staged and unstaged diffs from the client root. Read [the art apps guide](06-art-apps-and-challenges.md) and check the first incomplete step. Re-run the last relevant check before continuing. Preserve unrelated work.

**At each stopping point**, update the table above with the exact next action, files in progress, last command and result, and any failing viewport or blocker. Tick a step only after its exit check passes. Append a row to the work log even when stopping mid-step. Record a commit if one exists, otherwise identify the uncommitted files. Keep this plan current without relying on chat history.

## Agreed design

![Reviewed layouts with light grey tools, a divider and active button shadows](paint-editor-reference.png)

The local interactive reference is `../ARTWORLD-mockup/ARTWORLD.html` relative to the client root. It includes a blank canvas toggle. Use the image above if the sibling folder is unavailable. The mockup demonstrates appearance and proportions only.

- Centre the workspace as a group. Keep the square canvas, lavender background, ARTWORLD icons and round white buttons. Leave room for close, clear and menu controls.
- Use a compact floating light grey toolbox (#F1F1F3) with a thin divider below the tool row. Active buttons have a purple offset shadow (3px 3px #7300ED). Available buttons are flat. Disabled buttons are faded, flat and inactive. Keep keyboard focus distinct.
- Keep the colour wheel and brightness control visible. Place tools to the left when space permits and below when that fits better. Include square windows, phones in both orientations, tablets and desktops.
- Stop-motion and Animal Challenge share the lavender vertical frame strip to the right of the canvas in every layout. Only the thumbnail list may scroll. Keep playback, onion skin and add-frame controls reachable whenever applicable.
- Preserve artwork data, drawing resolution, save behaviour and category routing. No backend changes.

## Implementation checkpoints

### [x] 1. Establish a repeatable baseline

- Inspect `src/routes/components/AppLoader.svelte`, `AppContainer.svelte`, `src/routes/apps/DrawingApp.svelte`, `StopMotionApp.svelte` and `src/routes/components/ColorPicker.svelte`. Locate the actual menu hit area and check the clear button after the first stroke.
- Record screenshots and bounding rectangles for the canvas, brush controls, wheel, brightness slider, frame controls and outer buttons. Compare drawing with stop-motion at identical dimensions. Include a near-square resize without reloading.
- Record a repeatable browser check and its invocation in the log. If using an isolated component harness, distinguish it from full game verification. Run `npm test` for the baseline. The repo's dev and build scripts regenerate configuration and assets. Inspect the working tree before and after running them.

**Exit check** — The check detects the clipped wheel at 1704 × 2000 and the extra space required by animation at 820 × 1180. Record any differences from the earlier isolated reproduction.

### [x] 2. Calculate the layout and test it independently

- Add a small pure layout helper next to DrawingApp and a Vitest suite such as `tests/paint-layout.test.js`. Inputs include available editor width and height, safe margins, control sizes, gaps and whether frames are present.
- Compare two arrangements. For each, reserve outer controls and the optional right strip, then subtract the toolbox and gap from the appropriate axis. The square side is the smaller remaining dimension. Choose the largest usable square with enough space for every control. Prefer the lower toolbox on a tie. Centre the result within the usable area.
- Specify compact arrangements for short landscape phones and narrow portrait phones. Test the transition on either side of each layout change. Keep control sizes usable and document the smallest supported window if a physical limit is reached.

**Exit check** — Run `npm test -- tests/paint-layout.test.js`. Both modes pass the matrix below with positive square sizes, no overlaps, balanced free space and a right-hand frame strip where required.

### [x] 3. Connect the workspace and Fabric canvases

- In DrawingApp, replace the independent orientation, 600px, 95vw and 86vh rules with one layout result. Measure the available app container on mount and resize. Account for mobile browser chrome and safe areas. Clean up observers on unmount.
- Apply the same square size to the paper, Fabric drawing layer, anti-flicker layer, cursor and onion skin. Update zoom and pointer offsets after positioning. Avoid recreating canvases or resetting history during resize.
- Keep shell changes scoped to paint apps. Check that the fixed menu, close and conditional clear buttons cannot cover the paper or controls.

**Exit check** — Draw near each corner, rotate, resize through square and back, then erase, sample colour, undo and redo. Strokes, cursor, eyedropper and onion skin remain aligned and artwork survives.

### [x] 4. Build the toolbox and its states

- Apply the agreed panel, divider and button styling. Retain the original icons and tool order. Use the available toolbox dimensions to arrange brushes, size, pipette, wheel and brightness. Remove picker sizing that independently switches on viewport orientation.
- Keep the wheel mounted when changing tools. DrawingApp currently swaps draw, erase and save branches and can set the tab to null on repeated taps. Keep the active state accurate. Preserve eraser size, title input, image and flipbook downloads, and eyedropper confirmation near screen edges.
- Proposed behaviour for states outside the mockup — keep the palette visible but disable editing during playback. Preserve the workspace position. Use a compact save panel that leaves the wheel visible and check the mobile keyboard.

**Exit check** — Switch tools repeatedly, change brush and colour, open save, focus the title, return to drawing and toggle playback. Check flat, active and disabled states, including undo before and after a stroke. Verify the wheel remains fully visible and circular.

### [x] 5. Integrate the vertical frame strip

- In StopMotionApp and the DrawingApp slot, replace portrait horizontal scrolling and conflicting inline sizes with a single right-hand column. Pin play/pause, onion skin and add outside the vertically scrolling thumbnails. Keep the selected frame in view.
- Preserve frame selection, deletion, frame limit, preview and the existing Animal Challenge category. Check frame controls with touch and mouse.

**Exit check** — Test 1, 4 and 12 frames, adding through the limit, selecting the last frame, deleting, previewing and rotating. Repeat on Animal Challenge. The strip stays vertical, the page stays still and preview does not move the canvas.

### [ ] 6. Verify the integrated editor and record the handoff

- Repeat Step 1 against the integrated app. Compare screenshots with the reference, with blank and populated canvases. Inspect visible bounds including clipping by ancestors and overlaps with fixed buttons. Test touch, mouse, browser zoom, live resizing and mobile keyboard behaviour.
- Run `npm test` and `npm run lint`. Record failures separately from baseline issues. Check `git diff --check` and review `git status --short` for generated or unrelated files.
- Save and reopen test artwork. Verify a 2048 × 2048 drawing and 1024 × 1024 per animation frame in the exported strip. Verify frame order, flipbook download and category. Smoke-test house, flower challenge and avatar because they share these components.
- Attach screenshot locations and results to the log. Mark any untested device or interaction explicitly. Update the handoff status only after verification.

**Exit check** — All agreed layouts and interactions pass, or remaining failures are recorded with exact reproduction steps and an open checkpoint.

## Viewport matrix

Use CSS pixels. Exercise each row with drawing and stop-motion. Repeat representative wide, square and phone cases in Animal Challenge.

| Viewports | Check especially |
| --- | --- |
| 1704 × 2000, 1591 × 2037 | Original portrait clipping and palette spacing |
| 1576 × 1379, 1440 × 900, 1024 × 768 | Centring and clear space around the menu |
| 900 × 900, 768 × 800, 390 × 390 | Square and near-square transitions, room for controls |
| 820 × 1180, 390 × 844, 320 × 568 | Lower toolbox, visible wheel and vertical frames |
| 844 × 390, 568 × 320 | Short landscape windows, touch targets and thumbnail scrolling |

## Work log

| Date | Step and files | Verification and evidence | Next action |
| --- | --- | --- | --- |
| 2026-12-31 | Planning only. Plan and PNG reference | Reviewed shared component paths and existing sizing rules. No application changes. | Start Step 1 |

| 2026-12-31 | 1. Baseline | 50 tests passed. Chrome wheel bottom at 1704 × 2000 was 2134px for drawing. At 820 × 1180 it was 1230px for animation. | Calculate usable area |
| 2026-12-31 | 2. Layout | npm test -- tests/paint-layout.test.js passed 15 sizes with and without the rail. | Integrate |
| 2026-12-31 | 3–5. Shared layout and controls | Svelte measures the workspace inside safe margins. Fabric stroke survived portrait to landscape resize. Wheel visible through draw, erase and download. Vertical list scrolled to frame 12. | Verify exports and integration |
| 2026-12-31 | 6. Verification in progress | Fixed an export hang after undo/redo by updating the stored frame on redo. Real Fabric and Svelte in isolated Chrome with session and backend stubs. Local temporary scripts run from client root with NODE_PATH=$PWD/node_modules node /tmp/paint-check.cjs and node /tmp/paint-action.cjs with the same NODE_PATH. Temporary screenshots in /tmp/DrawingApp390-844.png and /tmp/StopMotionApp320-568.png. | Check signed-in routes, actual touch and keyboard, eyedropper, onion skin, frame order, flipbook, save/reopen and shared app variants. |
| 2026-12-31 | 6. Shell and export checks | AppContainer and AdminMenu with a stub admin profile in /tmp/paint-shell.cjs passed bounds checks at all 13 matrix sizes in each mode. Additional short-screen checks passed at 320 × 390 and 420 × 480. Selected screenshots in ../ARTWORLD-mockup/implemented/. Verified 2048 × 2048 after redo and 11264 × 1024 after deleting frame 12. All 65 tests passed. Vite build with write disabled and git diff --check passed. Changed source files passed ESLint. Repository lint reported 139 errors and 101 warnings elsewhere. | Finish Step 6 on signed-in devices. |
